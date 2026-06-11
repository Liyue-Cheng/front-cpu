/**
 * CPU流水线主控制器（解耦版）
 *
 * 通过依赖注入实现零耦合架构
 */

import { InstructionFetchStage } from './stages/IF'
import { SchedulerStage } from './stages/SCH'
import { ExecuteStage } from './stages/EX'
import { ResponseStage } from './stages/RES'
import { WriteBackStage } from './stages/WB'
import type { DispatchOptions, InstructionSource, QueuedInstruction } from './types'
import { InstructionStatus } from './types'
import type { IReactiveState, IHttpClient, ICorrelationIdGenerator } from './interfaces'
import type { ISADefinition } from './isa/types'
import type { ResourceStrategyConfig } from './scheduling/types'
import type { ResourceStrategyRegistry } from './scheduling/ResourceStrategyRegistry'
import { isInstructionCancelled, cancelInstruction } from './utils/InstructionCancellation'
import { InterruptController } from './interrupt/InterruptController'
import { buildCompletionNotice } from './interrupt/completion'
import { PipelineDeps, buildStrategyRegistry } from './deps'
import type { PipelineLoggingOverride } from './deps'
import type { ExecutorFn } from './executors'

export interface PipelineStatus {
  ifBufferSize: number
  schPendingSize: number
  schActiveSize: number
  totalCompleted: number
  totalFailed: number
  totalCancelled: number
}

/**
 * Pipeline配置
 */
export interface PipelineConfig {
  /** Tick间隔（ms），默认16 */
  tickInterval?: number
  /** 最大并发数，默认10 */
  maxConcurrency?: number
  /** 响应式状态工厂（用于适配不同框架） */
  reactiveStateFactory?: <T>(initialValue: T) => IReactiveState<T>

  // ==================== 实例级依赖（全部可选；未提供时回落全局默认） ====================
  /** 实例级 ISA（隔离场景用；默认共享 registerISA 的全局注册表） */
  isa?: ISADefinition
  /** 实例级调度策略（数组就地建表，或直接传 registry 实例） */
  resourceStrategies?: ResourceStrategyConfig[] | ResourceStrategyRegistry
  /** 实例级 CorrelationId 生成器 */
  correlationIdGenerator?: ICorrelationIdGenerator
  /** 实例级 HTTP 客户端 */
  httpClient?: IHttpClient
  /** 实例级 executor 注册（声明式执行的可插拔 transport） */
  executors?: Record<string, ExecutorFn>
  /** 实例级 logging 覆盖（collector / console / captureCallSource 三槽） */
  logging?: PipelineLoggingOverride
}

/**
 * 默认状态实现（非响应式）
 */
function createPlainState<T>(initialValue: T): IReactiveState<T> {
  let value = initialValue
  const subscribers: Array<(value: T) => void> = []

  return {
    get value() {
      return value
    },
    setValue(newValue: T) {
      value = newValue
      subscribers.forEach((cb) => cb(value))
    },
    subscribe(callback) {
      subscribers.push(callback)
      return () => {
        const index = subscribers.indexOf(callback)
        if (index > -1) subscribers.splice(index, 1)
      }
    },
  }
}

export class Pipeline {
  private IF: InstructionFetchStage
  private SCH: SchedulerStage
  private EX: ExecuteStage
  private RES: ResponseStage
  private WB: WriteBackStage

  private isRunning = false
  private tickInterval: ReturnType<typeof setInterval> | null = null
  private readonly TICK_INTERVAL_MS: number
  private readonly MAX_CONCURRENCY: number
  private totalCompleted = 0
  private totalFailed = 0
  private totalCancelled = 0

  // 响应式状态
  public status: IReactiveState<PipelineStatus>

  /**
   * 中断控制器（实例级，每个 Pipeline 一份）。
   * 外部事件源用 interrupts.raise() 递交中断，应用用 interrupts.register() 注册 ISR；
   * 指令终态时 Pipeline 自动把 CompletionNotice 送达声明了 instructions 的 ISR。
   */
  public readonly interrupts: InterruptController

  /** 依赖解析器：实例优先、全局兜底（getter 调用时解析） */
  private readonly deps: PipelineDeps

  // 🔥 Promise resolvers for awaitable dispatch
  private promiseResolvers = new Map<
    string,
    {
      resolve: (result: any) => void
      reject: (error: Error) => void
    }
  >()

  // ==================== 调度泵与重入防护 ====================
  /** 泵守卫：scheduleNext 同步栈内重入时只置标志，由外层 do-while 消化 */
  private scheduling = false
  private schedulePending = false
  /**
   * 已认领指令（防双执行）。泵守卫不跨 await 栈：带 async validate 的指令在
   * timestamps.EX 落地前存在 await 窗口，期间再次进入的 processActiveInstructions
   * 会二次执行同一指令——同步登记认领是第二道防护，与泵缺一不可。
   */
  private claimedInstructions = new Set<string>()
  /** 代数计数：reset 后 in-flight 指令的僵尸 finally 不得污染新状态 */
  private generation = 0

  constructor(config: PipelineConfig = {}) {
    // 配置参数
    this.TICK_INTERVAL_MS = config.tickInterval ?? 16
    this.MAX_CONCURRENCY = config.maxConcurrency ?? 10

    // 创建响应式状态
    const stateFactory = config.reactiveStateFactory ?? createPlainState
    this.status = stateFactory<PipelineStatus>({
      ifBufferSize: 0,
      schPendingSize: 0,
      schActiveSize: 0,
      totalCompleted: 0,
      totalFailed: 0,
      totalCancelled: 0,
    })

    // 组装依赖解析器（实例优先、全局兜底）
    this.deps = new PipelineDeps({
      isa: config.isa,
      resourceStrategies: buildStrategyRegistry(config.resourceStrategies),
      correlationIdGenerator: config.correlationIdGenerator,
      httpClient: config.httpClient,
      executors: config.executors,
      logging: config.logging,
    })

    // 创建流水线阶段
    this.IF = new InstructionFetchStage(this.deps)
    this.SCH = new SchedulerStage(this.MAX_CONCURRENCY, this.deps)
    this.EX = new ExecuteStage(this.deps)
    this.RES = new ResponseStage()
    this.WB = new WriteBackStage(this.deps)
    this.interrupts = new InterruptController(this.deps)
  }

  /**
   * 发射指令（外部API）
   *
   * @returns Promise that resolves with the instruction result or rejects with error
   */
  dispatch<TPayload, TResult = any>(
    type: string,
    payload: TPayload,
    source: InstructionSource = 'user',
    options?: DispatchOptions
  ): Promise<TResult> {
    return new Promise((resolve, reject) => {
      // 🔒 检查流水线是否在运行
      if (!this.isRunning) {
        console.warn('%c⚠️ 流水线未启动，指令被拒绝', 'color: #FF9800; font-weight: bold', {
          type,
          payload,
        })
        reject(new Error('Pipeline is not running'))
        return
      }

      // 🔍 优先使用编译期注入来源，未注入时再 fallback 到运行时 stack 解析
      const callSource = options?.callSource ?? this.deps.captureCallSource(1)

      // IF: 获取指令
      const instruction = this.IF.fetchInstruction(type, payload, source, callSource, options?.tags)

      // 🔥 保存 Promise resolvers
      this.promiseResolvers.set(instruction.id, { resolve, reject })

      // 入队/调度若同步抛错，必须收回 resolver 并 reject，否则 promise 永远 pending
      try {
        // 🎯 记录指令创建事件
        this.deps.collector.onInstructionCreated(instruction)
        this.deps.console.onInstructionCreated(instruction)

        // 加入调度队列并立即调度（统一走泵）
        this.SCH.addInstruction(instruction)
        this.scheduleNext()
      } catch (err) {
        this.promiseResolvers.delete(instruction.id)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  /**
   * 调度泵——所有调度入口（dispatch / 心跳 tick / 指令完成 / 取消处理 / flush）统一走这里。
   *
   * 同步栈内重入退化为置 schedulePending 标志，由外层 do-while 消化，
   * 彻底消除嵌套遍历；指令完成后立即再调度，16ms 心跳只是兜底。
   */
  private scheduleNext(): void {
    if (!this.isRunning) return
    if (this.scheduling) {
      this.schedulePending = true
      return
    }
    this.scheduling = true
    try {
      do {
        this.schedulePending = false
        this.settleCancelledPending()
        this.SCH.tick()
        this.processActiveInstructions()
      } while (this.schedulePending)
      this.updateStatus()
    } finally {
      this.scheduling = false
    }
  }

  /**
   * 即时结算被取消的 pending 指令（flush 命中后不必等它被发射才 reject）
   */
  private settleCancelledPending(): void {
    for (const instruction of this.SCH.drainCancelledPending()) {
      this.handleCancelledInstruction(instruction)
    }
  }

  /**
   * 启动流水线
   */
  start(): void {
    if (this.isRunning) return

    this.isRunning = true

    // 心跳 tick（兜底）：常规调度由 scheduleNext 在 dispatch/完成/取消时即时驱动
    this.tickInterval = globalThis.setInterval(() => {
      this.scheduleNext()
    }, this.TICK_INTERVAL_MS)

    console.log('%c🚀 CPU流水线已启动', 'color: #2196F3; font-weight: bold')
  }

  /**
   * 停止流水线
   */
  stop(): void {
    if (!this.isRunning) return

    this.isRunning = false

    if (this.tickInterval !== null) {
      globalThis.clearInterval(this.tickInterval)
      this.tickInterval = null
    }

    console.log('%c⏸️ CPU流水线已停止', 'color: #FF9800; font-weight: bold')
  }

  /**
   * 重置流水线
   */
  reset(): void {
    this.stop()

    // 🔥 进入新代：in-flight 指令的僵尸 finally 不再污染 reset 后的计数与通知
    this.generation++

    // 🔥 中止 in-flight：触发 abort 信号，让检查 signal 的用户代码尽快退出
    for (const instruction of this.SCH.getActiveInstructions()) {
      cancelInstruction(instruction, 'Pipeline was reset', 'SCH')
    }

    // 清空所有阶段
    this.IF.clear()
    this.SCH.clear()
    this.claimedInstructions.clear()

    // 🔥 Reject all pending promises
    for (const [, resolver] of this.promiseResolvers.entries()) {
      resolver.reject(new Error('Pipeline was reset'))
    }
    this.promiseResolvers.clear()

    // 重置状态
    this.totalCompleted = 0
    this.totalFailed = 0
    this.totalCancelled = 0
    this.status.setValue({
      ifBufferSize: 0,
      schPendingSize: 0,
      schActiveSize: 0,
      totalCompleted: 0,
      totalFailed: 0,
      totalCancelled: 0,
    })

    console.log('%c🔄 CPU流水线已重置', 'color: #9C27B0; font-weight: bold')
  }

  /**
   * 处理正在执行的指令（同步函数，泵内调用）
   */
  private processActiveInstructions(): void {
    const activeInstructions = this.SCH.getActiveInstructions()

    for (const instruction of activeInstructions) {
      // 已经在执行中，跳过
      if (instruction.timestamps.EX) {
        continue
      }

      // 🔥 已认领防双执行：timestamps.EX 在 async validate 之后才落地，
      // 不能作为唯一防重入依据（await 窗口内会被二次执行）
      if (this.claimedInstructions.has(instruction.id)) {
        continue
      }
      this.claimedInstructions.add(instruction.id)

      // 🔥 检查是否已被取消（switchMap 等场景）
      if (isInstructionCancelled(instruction)) {
        // 立即处理取消，不再进入执行流程
        try {
          this.handleCancelledInstruction(instruction)
        } finally {
          this.claimedInstructions.delete(instruction.id)
        }
        continue
      }

      // 异步执行指令（认领在 executeInstruction 的 finally 里释放）
      this.executeInstruction(instruction)
    }
  }

  /**
   * 处理已取消的指令
   * 直接完成清理工作，不再进入 EX/RES/WB 流程
   */
  private handleCancelledInstruction(instruction: QueuedInstruction): void {
    // 标记 WB 时间戳（虽然没有真正执行 WB）
    instruction.timestamps.WB = Date.now()

    // 释放资源
    this.SCH.releaseInstruction(instruction.id)

    // 计算持续时间
    const duration =
      (instruction.timestamps.WB || Date.now()) - (instruction.timestamps.IF || Date.now())

    // 记录取消事件
    this.deps.collector.onInstructionCancelled(instruction)
    this.deps.console.onInstructionCancelled(instruction, duration)
    this.totalCancelled += 1

    // Reject Promise
    const resolver = this.promiseResolvers.get(instruction.id)
    if (resolver) {
      resolver.reject(instruction.error || new Error('Instruction was cancelled'))
      this.promiseResolvers.delete(instruction.id)
    }

    // 🔔 完成通知：取消也是终态——ISR 的去重表需要知道"这条操作没发生"
    this.interrupts.notify(buildCompletionNotice(instruction, false, this.deps.getISA()))

    // 资源已释放，立即再调度（泵内调用时退化为置标志）
    this.scheduleNext()
    this.updateStatus()
  }

  /**
   * 执行单个指令
   *
   * 整体 try/catch/finally：RES/WB 自身抛错也不会泄漏 resolver、不会悬挂资源锁——
   * settle、释放、完成通知全部在 finally 里必达。
   */
  private async executeInstruction(instruction: QueuedInstruction): Promise<void> {
    let success = false
    let executionError: Error | undefined
    // 捕获代数：reset 后的僵尸 finally 不得污染新状态
    const generation = this.generation

    try {
      try {
        // EX: 执行
        await this.EX.execute(instruction)
      } catch (err) {
        executionError = err as Error
      }

      // RES: 处理响应
      success = this.RES.processResponse(instruction, executionError).success

      // WB: 写回
      await this.WB.writeBack(instruction, success)

      // commit 失败时 WB 把状态置为 FAILED（不抛错），这里必须跟着改判，
      // 否则会错记 committed 并错误地 resolve promise
      if (instruction.status === InstructionStatus.FAILED) {
        success = false
      }
    } catch (internalErr) {
      // RES/WB 自身抛错：标记失败，让 finally 走 reject 路径
      success = false
      if (!instruction.error) {
        instruction.error =
          internalErr instanceof Error ? internalErr : new Error(String(internalErr))
      }
    } finally {
      // 释放认领（必达）
      this.claimedInstructions.delete(instruction.id)

      if (generation !== this.generation) {
        // 🧟 reset 之后的僵尸收尾：reset 已经 reject 过 promise、清过资源，
        // 这里不计数、不发事件、不发完成通知、不触发调度，仅确保自身引用清理
        this.promiseResolvers.delete(instruction.id)
      } else {
        this.finalizeInstruction(instruction, success, executionError)
      }
    }
  }

  /**
   * 指令终态收尾（资源释放、计数、settle、完成通知、再调度）
   */
  private finalizeInstruction(
    instruction: QueuedInstruction,
    success: boolean,
    executionError: Error | undefined
  ): void {
    {
      // 释放资源（必达）
      this.SCH.releaseInstruction(instruction.id)

      // 🎯 获取最终错误信息
      // 优先级：instruction.error（可能在 SCH/EX/RES 任何阶段设置） > 执行时捕获的错误 > 未知错误
      const finalError = instruction.error || executionError || new Error('未知错误')
      // 两个错误并存且不同时，把次要错误挂进 cause 链，不丢原始错误
      // （cause 是 ES2022 运行时特性，tsconfig lib 为 ES2020，手动断言不动编译配置）
      const causeCarrier = finalError as Error & { cause?: unknown }
      if (
        instruction.error &&
        executionError &&
        instruction.error !== executionError &&
        causeCarrier.cause === undefined
      ) {
        causeCarrier.cause = executionError
      }

      // 🎯 记录指令完成/失败/取消事件
      const duration =
        (instruction.timestamps.WB || Date.now()) - (instruction.timestamps.IF || Date.now())

      if (success) {
        // 成功
        this.deps.collector.onInstructionCommitted(instruction)
        this.deps.console.onInstructionSuccess(instruction, duration)
        this.totalCompleted += 1
      } else if (instruction.status === InstructionStatus.CANCELLED) {
        // 被取消（不算失败）
        this.deps.collector.onInstructionCancelled(instruction)
        this.deps.console.onInstructionCancelled(instruction, duration)
        this.totalCancelled += 1
      } else {
        // 失败
        this.deps.collector.onInstructionFailed(instruction, finalError)
        this.deps.console.onInstructionFailure(instruction, finalError, duration)
        this.totalFailed += 1
      }

      // 🔥 Settle Promise（必达，防泄漏）
      const resolver = this.promiseResolvers.get(instruction.id)
      if (resolver) {
        if (success) {
          resolver.resolve(instruction.result)
        } else {
          resolver.reject(finalError)
        }
        this.promiseResolvers.delete(instruction.id)
      }

      // 🔔 完成通知：在 promise settle 之后发出——微任务序保证
      // await dispatch 的调用方先看到结果，ISR 的 onCompletion 后到
      this.interrupts.notify(buildCompletionNotice(instruction, success, this.deps.getISA()))

      // 资源已释放，立即再调度（事件驱动；16ms 心跳只是兜底）。
      // 本函数运行在 fire-and-forget 的 async finally 上，异常必须就地吞掉，
      // 否则会变成 unhandled rejection
      try {
        this.scheduleNext()
      } catch (err) {
        console.error('[Pipeline] scheduleNext failed after instruction completion:', err)
      }
      this.updateStatus()
    }
  }

  /**
   * 按标签批量取消指令
   *
   * **取消是协作式的**：pending 指令立即结算；执行中的指令触发 abort 信号并
   * 丢弃结果，但底层副作用是否真正中止取决于其 execute 是否检查 signal
   * （声明式 request 已自动接入）。
   *
   * @param tags 要取消的标签（字符串或字符串数组）
   * @returns 取消的指令数量
   */
  flush(tags: string | string[]): number {
    const targetTags = Array.isArray(tags) ? tags : [tags]
    let cancelledCount = 0

    // 1. 取消 SCH 中的 pending 指令
    const pendingInstructions = this.SCH.getPendingInstructions()
    for (const instruction of pendingInstructions) {
      if (this.hasMatchingTags(instruction, targetTags)) {
        cancelInstruction(instruction, `Flushed by tags: ${targetTags.join(', ')}`, 'SCH')
        cancelledCount++
      }
    }

    // 2. 取消 SCH 中的 active 指令
    const activeInstructions = this.SCH.getActiveInstructions()
    for (const instruction of activeInstructions) {
      if (this.hasMatchingTags(instruction, targetTags)) {
        cancelInstruction(instruction, `Flushed by tags: ${targetTags.join(', ')}`, 'SCH')
        cancelledCount++
      }
    }

    // 🔥 立即结算：被取消的 pending 指令不等被发射才 reject（防 promise 悬挂）
    this.scheduleNext()

    return cancelledCount
  }

  /**
   * 检查指令是否包含匹配的标签
   */
  private hasMatchingTags(instruction: QueuedInstruction, targetTags: string[]): boolean {
    if (!instruction.tags || instruction.tags.length === 0) {
      return false
    }
    return targetTags.some(tag => instruction.tags!.includes(tag))
  }

  /**
   * 获取带特定标签的指令
   */
  getInstructionsByTags(tags: string[]): QueuedInstruction[] {
    const allInstructions = [
      ...this.SCH.getPendingInstructions(),
      ...this.SCH.getActiveInstructions()
    ]
    return allInstructions.filter(instruction => this.hasMatchingTags(instruction, tags))
  }

  /**
   * 获取所有活跃标签
   */
  getActiveTags(): string[] {
    const allInstructions = [
      ...this.SCH.getPendingInstructions(),
      ...this.SCH.getActiveInstructions()
    ]
    const tagSet = new Set<string>()
    for (const instruction of allInstructions) {
      if (instruction.tags) {
        instruction.tags.forEach(tag => tagSet.add(tag))
      }
    }
    return Array.from(tagSet)
  }

  /**
   * 获取标签统计信息
   */
  getTagStats(): Record<string, number> {
    const allInstructions = [
      ...this.SCH.getPendingInstructions(),
      ...this.SCH.getActiveInstructions()
    ]
    const tagStats: Record<string, number> = {}
    for (const instruction of allInstructions) {
      if (instruction.tags) {
        instruction.tags.forEach(tag => {
          tagStats[tag] = (tagStats[tag] || 0) + 1
        })
      }
    }
    return tagStats
  }

  /**
   * 更新流水线状态
   */
  private updateStatus(): void {
    this.status.setValue({
      ifBufferSize: this.IF.getBufferSize(),
      schPendingSize: this.SCH.getPendingQueueSize(),
      schActiveSize: this.SCH.getActiveCount(),
      totalCompleted: this.totalCompleted,
      totalFailed: this.totalFailed,
      totalCancelled: this.totalCancelled,
    })
  }

  /**
   * 获取流水线状态（供外部使用）
   */
  getStatus(): PipelineStatus {
    return this.status.value
  }

  /**
   * 获取IF缓冲区
   */
  getIFBuffer(): QueuedInstruction[] {
    return this.IF.getBuffer()
  }

  /**
   * 获取SCH pending队列
   */
  getSCHPendingQueue(): QueuedInstruction[] {
    return this.SCH.getPendingQueue()
  }

  /**
   * 获取SCH active指令
   */
  getSCHActiveInstructions(): QueuedInstruction[] {
    return this.SCH.getActiveInstructions()
  }
}
