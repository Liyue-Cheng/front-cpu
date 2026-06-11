/**
 * 全局默认依赖（"实例优先、全局兜底"模式的兜底层）
 *
 * 这里只放需要被 deps.ts 读取、又不能留在原模块（会形成循环依赖）的全局。
 * httpClient 留在 utils/request.ts（无环），logging 留在 logging/runtime.ts（无环）。
 */

import type { ICorrelationIdGenerator } from './interfaces'

let correlationIdGenerator: ICorrelationIdGenerator | null = null

/**
 * 设置全局 CorrelationId 生成器（作为所有 Pipeline 实例的默认值；
 * 实例可通过 PipelineConfig.correlationIdGenerator 覆盖）
 */
export function setCorrelationIdGenerator(generator: ICorrelationIdGenerator): void {
  correlationIdGenerator = generator
}

/** @internal 供 deps.ts 兜底读取 */
export function getGlobalCorrelationIdGenerator(): ICorrelationIdGenerator | null {
  return correlationIdGenerator
}
