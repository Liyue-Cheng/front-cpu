/**
 * FrontCPU - 前端指令执行系统
 *
 * 解耦版：通过依赖注入实现零耦合架构
 */

// 核心Pipeline
export { Pipeline } from './Pipeline'
export type { PipelineStatus, PipelineConfig } from './Pipeline'

// 核心类型
export type {
  QueuedInstruction,
  InstructionContext,
  InstructionSource,
  DispatchOptions,
  InstructionStatus,
  PipelineStage,
  WriteBackExecution,
} from './types'
export {
  PipelineStage as PipelineStageEnum,
  InstructionStatus as InstructionStatusEnum,
} from './types'

// ISA相关
export { registerISA, getISA, clearISA } from './isa'
export type { ISADefinition, InstructionDefinition } from './isa/types'
export type {
  InstructionMeta,
  HttpMethod,
  RequestConfig,
  MultiRequestConfig,
  OptimisticSnapshot,
  OptimisticConfig,
  SchedulingStrategy,
} from './isa/types'

// 调度策略
export type { ResourceStrategyConfig, StrategyContext } from './scheduling'
export {
  registerResourceStrategy,
  registerResourceStrategies,
  setDefaultSchedulingStrategy,
} from './scheduling'
export { ResourceStrategyRegistry } from './scheduling/ResourceStrategyRegistry'

// 实例级依赖（实例优先、全局兜底）
export type { PipelineLoggingOverride, PipelineDepsConfig } from './deps'

// 中断系统
export { InterruptController, EchoSuppressor, createLoggedEchoSuppressor } from './interrupt'
export type {
  InterruptEvent,
  ISRRegistration,
  CompletionNotice,
  CompletionStatus,
  EchoSuppressorOptions,
} from './interrupt'

// 依赖注入
export { setHttpClient } from './utils/request'
export { setCorrelationIdGenerator } from './stages/IF'

// 抽象接口
export type {
  IHttpClient,
  ILogger,
  ICorrelationIdGenerator,
  IReactiveState,
  RequestConfig as IRequestConfig,
} from './interfaces'

// 指令取消工具
export {
  cancelInstruction,
  isInstructionCancelled,
  getCancellationInfo,
  cancelInstructions,
} from './utils/InstructionCancellation'

// 可取消工具
export { makeAbortable, cancellableDelay } from './utils/abortable'
