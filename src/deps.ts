/**
 * PipelineDeps —— 依赖解析器（实例优先、全局兜底）
 *
 * 治理全局单例的核心机制：每个 Pipeline 持有一份 PipelineDeps，
 * 所有 getter 在**调用时**解析（实例配置 ?? 当前全局值）。
 *
 * - logging 全局是 ESM live binding（setLoggingProvider 替换变量绑定），
 *   调用时读取保证"先 new Pipeline 再 setLoggingProvider"的时序依然成立；
 * - 全局 API（registerISA / registerResourceStrategy / setCorrelationIdGenerator /
 *   setHttpClient / setLoggingProvider）语义不变，作为所有实例的默认值；
 * - 需要隔离的场景（多 Pipeline、单元测试）通过 PipelineConfig 传实例级配置。
 */

import { getISA } from './isa'
import {
  resourceStrategyRegistry,
  ResourceStrategyRegistry,
} from './scheduling/ResourceStrategyRegistry'
import { cpuEventCollector, cpuConsole, captureCallSource } from './logging/runtime'
import type { CPUEventCollectorLike, CPUConsoleLike } from './logging/runtime'
import { getGlobalHttpClient } from './utils/request'
import { getGlobalCorrelationIdGenerator } from './globals'
import { getGlobalExecutor } from './executors'
import type { ExecutorFn } from './executors'
import type { ISADefinition } from './isa/types'
import type { ResourceStrategyConfig } from './scheduling/types'
import type { IHttpClient, ICorrelationIdGenerator } from './interfaces'
import type { CallSource } from './logging/types'

/**
 * 实例级 logging 覆盖（三槽可分别覆盖；cpuLogger 不在注入面内，仅 debug 装配使用）
 */
export interface PipelineLoggingOverride {
  cpuEventCollector?: CPUEventCollectorLike
  cpuConsole?: CPUConsoleLike
  captureCallSource?: (skipFrames?: number) => CallSource | undefined
}

export interface PipelineDepsConfig {
  isa?: ISADefinition
  resourceStrategies?: ResourceStrategyRegistry
  correlationIdGenerator?: ICorrelationIdGenerator
  httpClient?: IHttpClient
  executors?: Record<string, ExecutorFn>
  logging?: PipelineLoggingOverride
}

/**
 * 把 PipelineConfig.resourceStrategies 的两种输入形态归一为 registry 实例
 */
export function buildStrategyRegistry(
  input?: ResourceStrategyConfig[] | ResourceStrategyRegistry
): ResourceStrategyRegistry | undefined {
  if (!input) return undefined
  if (Array.isArray(input)) {
    const registry = new ResourceStrategyRegistry()
    registry.registerBatch(input)
    return registry
  }
  return input
}

export class PipelineDeps {
  constructor(private readonly cfg: PipelineDepsConfig = {}) {}

  /** ISA：实例配置 ?? 全局注册表（调用时解析，后续 registerISA 仍然生效） */
  getISA(): ISADefinition {
    return this.cfg.isa ?? getISA()
  }

  get strategyRegistry(): ResourceStrategyRegistry {
    return this.cfg.resourceStrategies ?? resourceStrategyRegistry
  }

  get correlationIdGenerator(): ICorrelationIdGenerator | null {
    return this.cfg.correlationIdGenerator ?? getGlobalCorrelationIdGenerator()
  }

  get httpClient(): IHttpClient | null {
    return this.cfg.httpClient ?? getGlobalHttpClient()
  }

  getExecutor(name: string): ExecutorFn | undefined {
    return this.cfg.executors?.[name] ?? getGlobalExecutor(name)
  }

  /** 实例配置 ?? 当前全局 live binding（不可在构造时快照） */
  get collector(): CPUEventCollectorLike {
    return this.cfg.logging?.cpuEventCollector ?? cpuEventCollector
  }

  get console(): CPUConsoleLike {
    return this.cfg.logging?.cpuConsole ?? cpuConsole
  }

  get captureCallSource(): (skipFrames?: number) => CallSource | undefined {
    return this.cfg.logging?.captureCallSource ?? captureCallSource
  }
}
