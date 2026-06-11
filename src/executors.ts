/**
 * Executor 注册表——声明式执行的可插拔 transport
 *
 * 指令的执行体有三种形态（三选一，优先级 executor > request > execute）：
 * - `executor: 'name'` + `config`：使用已注册的 executor，config 由 executor
 *   自行解释，库只透传——"键是硬的，值是软的"应用于执行层。
 * - `request`：内置的 HTTP 形态（概念上是一个内置 executor）。
 * - `execute`：内联逃生舱。
 *
 * 注册遵循"实例优先、全局兜底"：registerExecutor 设置全局默认，
 * PipelineConfig.executors 提供实例级覆盖。
 */

import type { InstructionContext } from './types'

/**
 * Executor 函数签名。
 *
 * @param config  指令上声明的 config，原样透传（executor 自定义其结构与解释）
 * @param payload 指令负载
 * @param context 指令上下文（correlationId 等）
 * @param signal  取消信号——executor 应尽量接入（fetch/ipc 等支持 signal 的 API
 *                直接透传）；不接入时库仍会丢弃结果，但副作用无法被真正中止
 */
export type ExecutorFn<TConfig = unknown, TResult = unknown> = (
  config: TConfig,
  payload: unknown,
  context: InstructionContext,
  signal?: AbortSignal
) => Promise<TResult>

// 全局注册表（作为所有 Pipeline 实例的默认值）
const globalExecutors = new Map<string, ExecutorFn>()

/**
 * 注册全局 executor（同名替换；实例可通过 PipelineConfig.executors 覆盖）
 */
export function registerExecutor<TConfig = unknown, TResult = unknown>(
  name: string,
  executor: ExecutorFn<TConfig, TResult>
): void {
  globalExecutors.set(name, executor as ExecutorFn)
}

/** @internal 供 deps.ts 兜底读取 */
export function getGlobalExecutor(name: string): ExecutorFn | undefined {
  return globalExecutors.get(name)
}

/** 清空全局注册表（用于测试） */
export function clearExecutors(): void {
  globalExecutors.clear()
}
