/**
 * EX阶段：Execute（执行）
 *
 * 支持：
 * 1. 声明式请求（单个或多个）
 * 2. 自定义执行逻辑
 * 3. 乐观更新 + 自动回滚
 * 4. 超时控制（基于指令配置）
 */

import type { QueuedInstruction } from '../types'
import { InstructionStatus } from '../types'
import { executeRequest } from '../utils/request'
import { isInstructionCancelled } from '../utils/InstructionCancellation'
import { makeAbortable } from '../utils/abortable'
import { PipelineDeps } from '../deps'

export class ExecuteStage {
  constructor(private readonly deps: PipelineDeps = new PipelineDeps()) {}

  /**
   * 执行指令
   */
  async execute(instruction: QueuedInstruction): Promise<void> {
    // 🔥 在执行前检查指令是否已被取消（可能在 SCH 阶段被取消）
    if (isInstructionCancelled(instruction)) {
      throw instruction.error || new Error('Instruction was cancelled')
    }

    const isa = this.deps.getISA()[instruction.type]
    if (!isa) {
      throw new Error(`未找到指令定义: ${instruction.type}`)
    }

    try {
      // 步骤1: 前置验证
      if (isa.validate) {
        const isValid = await isa.validate(instruction.payload, instruction.context)
        if (!isValid) {
          throw new Error(`指令验证失败: ${instruction.type}`)
        }
      }

      // 步骤2: 执行乐观更新（可选）
      if (isa.optimistic?.enabled) {
        instruction.optimisticSnapshot = isa.optimistic.apply(
          instruction.payload,
          instruction.context
        )

        // 🎯 记录乐观更新应用事件
        this.deps.collector.onOptimisticApplied(
          instruction.id,
          instruction.type,
          instruction.context.correlationId,
          instruction.optimisticSnapshot,
          {}
        )
        this.deps.console.onOptimisticApplied(instruction)
      }

      // 步骤3: 标记 EX 阶段开始
      instruction.status = InstructionStatus.EXECUTING
      instruction.timestamps.EX = Date.now()

      // 步骤4: 执行网络请求/操作（带超时控制和取消控制）
      let result: unknown

      // 🔥 根据指令配置的超时时间创建执行 Promise
      // 执行体三选一，优先级：executor > request > execute
      const executePromise = (async () => {
        if (isa.executor) {
          // 声明式执行 - 使用已注册的 executor（任意 transport）
          const executorFn = this.deps.getExecutor(isa.executor)
          if (!executorFn) {
            throw new Error(
              `未注册的 executor: "${isa.executor}"（指令 ${instruction.type}）——` +
                `先调用 registerExecutor() 或通过 PipelineConfig.executors 注入`
            )
          }
          return await executorFn(
            isa.config,
            instruction.payload,
            instruction.context,
            instruction.abortController?.signal
          )
        } else if (isa.request) {
          // 声明式请求 - 传递 AbortSignal 与实例级 HTTP 客户端
          return await executeRequest(
            isa.request,
            instruction.payload,
            instruction.context,
            instruction.abortController?.signal,
            this.deps.httpClient ?? undefined
          )
        } else if (isa.execute) {
          // 自定义执行逻辑 - 传递包含 instruction 的 context
          const contextWithInstruction = {
            ...instruction.context,
            instruction // 让用户代码可以访问 abortController
          }
          return await isa.execute(instruction.payload, contextWithInstruction)
        } else {
          throw new Error(`指令 ${instruction.type} 没有 executor / request / execute 任何执行体`)
        }
      })()

      // 🔥 关键：将执行 Promise 包装为可取消版本
      // 即使用户代码不处理 AbortSignal，系统也能响应取消
      const abortableExecutePromise = makeAbortable(
        executePromise,
        instruction.abortController?.signal
      )

      // 🔥 如果指令定义了超时时间，应用超时控制
      if (isa.meta.timeout) {
        let timeoutId: ReturnType<typeof setTimeout> | undefined
        const timeoutPromise = new Promise<never>((_, reject) => {
          timeoutId = setTimeout(() => {
            // 超时不只让 race 提前返回，还要真正中止底层执行——
            // 否则用户代码/请求继续跑而锁已释放，同资源后继指令会与僵尸执行重叠
            if (instruction.abortController && !instruction.abortController.signal.aborted) {
              instruction.abortController.abort(`timeout after ${isa.meta.timeout}ms`)
            }
            reject(new Error(`指令 ${instruction.type} 执行超时（${isa.meta.timeout}ms）`))
          }, isa.meta.timeout)
        })

        try {
          // 三方竞争：执行、超时、取消
          result = await Promise.race([abortableExecutePromise, timeoutPromise])
        } finally {
          // 竞争结束必须清掉 timer，否则每条带超时的指令都留一个挂到超时才消失的定时器
          clearTimeout(timeoutId)
        }
      } else {
        // 双方竞争：执行、取消
        result = await abortableExecutePromise
      }

      // 保存结果
      instruction.result = result
    } catch (error) {
      // 保存错误信息（回滚由 WB 阶段统一处理）
      instruction.error = error as Error
      throw error
    }
  }
}
