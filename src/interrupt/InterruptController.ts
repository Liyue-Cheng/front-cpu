/**
 * InterruptController —— 中断控制器
 *
 * Pipeline 实例级组件（每个 Pipeline 一份，不是全局单例）。
 * 职责只有路由，不做去重——去重是 ISR 内项目特定的业务逻辑（用确定性判据，
 * 如服务端回传的 correlationId 精确匹配、与内存状态的内容比对）：
 *
 * - register：应用注册中断服务程序（ISR），声明处理哪些中断类型；
 * - raise：外部事件源（SSE 接收点、文件监视器等）主动递交中断，
 *          控制器按注册表把事件路由给匹配的 ISR；
 * - notify：Pipeline 在指令终态时调用（内部），把完成通知路由给
 *           声明了 instructions 的 ISR。
 *
 * 分发语义：同步匹配收集（先快照再分发，返回值准确且不受分发期间
 * register/unregister 影响），每个 ISR 在独立微任务中调用——
 * 调用栈与事件源隔离、ISR 内 dispatch 不会形成深度重入、微任务 FIFO 保序。
 * 错误隔离：ISR 同步抛错与异步 reject 都只记日志，不影响同批其他 ISR。
 */

import { matchesAnyPattern } from '../utils/pattern'
import { PipelineDeps } from '../deps'
import type { CompletionNotice, InterruptEvent, ISRRegistration } from './types'

interface RegistryEntry {
  registration: ISRRegistration<never>
  eventPatterns: string[]
  instructionPatterns: string[]
}

function toPatternArray(patterns: string | string[] | undefined): string[] {
  if (patterns === undefined) return []
  return Array.isArray(patterns) ? patterns : [patterns]
}

export class InterruptController {
  /** 注册表：name → 注册项（含预归一化的模式数组） */
  private registry = new Map<string, RegistryEntry>()

  constructor(private readonly deps: PipelineDeps = new PipelineDeps()) {}

  /**
   * 注册 ISR；同名替换；返回注销函数。
   */
  register<TData = unknown>(registration: ISRRegistration<TData>): () => void {
    const eventPatterns = toPatternArray(registration.events)
    if (eventPatterns.length === 0) {
      throw new Error(`ISR "${registration.name}" must declare at least one event pattern`)
    }
    const instructionPatterns = toPatternArray(registration.instructions)
    this.registry.set(registration.name, {
      registration: registration as ISRRegistration<never>,
      eventPatterns,
      instructionPatterns,
    })
    this.deps.collector.onInterruptRegistered?.(
      registration.name,
      eventPatterns,
      instructionPatterns
    )
    this.deps.console.onInterruptRegistered?.(registration.name, eventPatterns, instructionPatterns)
    return () => {
      this.unregister(registration.name)
    }
  }

  /** 按名注销；返回是否存在 */
  unregister(name: string): boolean {
    return this.registry.delete(name)
  }

  /** 当前已注册的 ISR 名单（调试用） */
  getRegisteredNames(): string[] {
    return Array.from(this.registry.keys())
  }

  /**
   * 外部事件源递交中断。
   *
   * @returns 匹配到的 ISR 数量；0 表示伪中断（spurious interrupt），打一条 warn。
   */
  raise<TData = unknown>(event: InterruptEvent<TData>): number {
    const frozen: InterruptEvent<TData> = Object.freeze({
      ...event,
      timestamp: event.timestamp ?? Date.now(),
    })

    // 同步匹配收集（快照），再微任务分发
    const matched: Array<{ name: string; entry: RegistryEntry }> = []
    for (const [name, entry] of this.registry) {
      if (matchesAnyPattern(frozen.type, entry.eventPatterns)) {
        matched.push({ name, entry })
      }
    }

    const matchedNames = matched.map((m) => m.name)
    const info = { correlationId: frozen.correlationId, resourceIds: frozen.resourceIds }
    this.deps.collector.onInterruptDispatched?.(frozen.type, frozen.source, matchedNames, info)
    this.deps.console.onInterruptDispatched?.(frozen.type, frozen.source, matchedNames, info)

    if (matched.length === 0) {
      console.warn(
        `[InterruptController] spurious interrupt: no ISR matches type "${frozen.type}" (source: ${frozen.source})`
      )
      return 0
    }

    for (const { name, entry } of matched) {
      queueMicrotask(() => {
        this.safeInvoke(name, () =>
          (entry.registration.onInterrupt as ISRRegistration<TData>['onInterrupt'])(frozen)
        )
      })
    }

    return matched.length
  }

  /**
   * Pipeline 内部使用：指令终态时路由完成通知。
   * 只送达 instructions 模式匹配的 ISR 的 onCompletion。
   */
  notify(notice: CompletionNotice): void {
    for (const [name, entry] of this.registry) {
      if (entry.instructionPatterns.length === 0) continue
      if (!entry.registration.onCompletion) continue
      if (!matchesAnyPattern(notice.instructionType, entry.instructionPatterns)) continue
      const onCompletion = entry.registration.onCompletion
      queueMicrotask(() => {
        this.safeInvoke(name, () => onCompletion(notice))
      })
    }
  }

  /** 清空注册表（注册关系是应用结构性配置，pipeline.reset() 不调用此方法） */
  clear(): void {
    this.registry.clear()
  }

  /** 安全调用：同步抛错与异步 reject 都捕获记日志，不再向上抛 */
  private safeInvoke(name: string, fn: () => void | Promise<void>): void {
    try {
      const ret = fn()
      if (ret && typeof (ret as Promise<void>).then === 'function') {
        ;(ret as Promise<void>).then(undefined, (err) => {
          this.reportISRError(name, err)
        })
      }
    } catch (err) {
      this.reportISRError(name, err)
    }
  }

  private reportISRError(name: string, err: unknown): void {
    console.error(`[InterruptController] ISR "${name}" threw:`, err)
  }
}
