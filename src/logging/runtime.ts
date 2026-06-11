import type { QueuedInstruction } from '../types'
import type { CallSource } from './types'

export interface CPUEventCollectorLike {
  onInstructionCreated: (instruction: QueuedInstruction) => void
  onInstructionCommitted: (instruction: QueuedInstruction) => void
  onInstructionCancelled: (instruction: QueuedInstruction) => void
  onInstructionFailed: (instruction: QueuedInstruction, error: Error) => void
  /** 中断：ISR 注册成功（CPUEventType.INTERRUPT_REGISTERED） */
  onInterruptRegistered?: (
    name: string,
    eventPatterns: string[],
    instructionPatterns?: string[]
  ) => void
  /** 中断：raise 完成路由（CPUEventType.INTERRUPT_DISPATCHED；matchedISRs 为空 = 伪中断） */
  onInterruptDispatched?: (
    eventType: string,
    source: string,
    matchedISRs: string[],
    info?: { correlationId?: string; resourceIds?: string[] }
  ) => void
  /**
   * 中断：ISR 侧去重命中（CPUEventType.INTERRUPT_DEDUPLICATED）。
   * 去重是 ISR 的业务逻辑，命中后**自愿上报**此事件做观测；
   * channel 由 ISR 自定（如 'correlationId'、'state-hash'）。
   */
  onInterruptDeduplicated?: (channel: string, key: string) => void
  onOptimisticApplied: (
    instructionId: string,
    instructionType: string,
    correlationId: string,
    snapshot: any,
    changes: any
  ) => void
  onOptimisticRolledBack: (
    instructionId: string,
    instructionType: string,
    correlationId: string,
    snapshot: any,
    reason: string,
    error?: Error
  ) => void
}

export interface CPUConsoleLike {
  onInstructionCreated: (instruction: QueuedInstruction) => void
  onInstructionSuccess: (instruction: QueuedInstruction, duration: number) => void
  onInstructionCancelled: (instruction: QueuedInstruction, duration: number) => void
  onInstructionFailure: (instruction: QueuedInstruction, error: Error, duration: number) => void
  onOptimisticApplied: (instruction: QueuedInstruction) => void
  onOptimisticRolledBack: (instruction: QueuedInstruction, reason: string) => void
  /** 中断：ISR 注册（VERBOSE 级别） */
  onInterruptRegistered?: (
    name: string,
    eventPatterns: string[],
    instructionPatterns?: string[]
  ) => void
  /** 中断：收到中断/伪中断（NORMAL / MINIMAL 级别） */
  onInterruptDispatched?: (
    eventType: string,
    source: string,
    matchedISRs: string[],
    info?: { correlationId?: string; resourceIds?: string[] }
  ) => void
  /** 中断：回声去重命中（NORMAL 级别；由 ISR 的业务逻辑去重自愿上报） */
  onInterruptDeduplicated?: (channel: string, key: string) => void
}

export interface CPULoggerLike {
  getQuickStats: () => {
    totalCompleted: number
    totalFailed: number
    totalCancelled: number
  }
}

export interface LoggingProvider {
  cpuEventCollector: CPUEventCollectorLike
  cpuConsole: CPUConsoleLike
  cpuLogger: CPULoggerLike
  captureCallSource: (skipFrames?: number) => CallSource | undefined
}

const noopEventCollector: CPUEventCollectorLike = {
  onInstructionCreated: () => {},
  onInstructionCommitted: () => {},
  onInstructionCancelled: () => {},
  onInstructionFailed: () => {},
  onOptimisticApplied: () => {},
  onOptimisticRolledBack: () => {},
}

const noopConsole: CPUConsoleLike = {
  onInstructionCreated: () => {},
  onInstructionSuccess: () => {},
  onInstructionCancelled: () => {},
  onInstructionFailure: () => {},
  onOptimisticApplied: () => {},
  onOptimisticRolledBack: () => {},
}

const noopLogger: CPULoggerLike = {
  getQuickStats: () => ({
    totalCompleted: 0,
    totalFailed: 0,
    totalCancelled: 0,
  }),
}

export let cpuEventCollector: CPUEventCollectorLike = noopEventCollector
export let cpuConsole: CPUConsoleLike = noopConsole
export let cpuLogger: CPULoggerLike = noopLogger
export let captureCallSource: (skipFrames?: number) => CallSource | undefined = () => undefined

export function setLoggingProvider(provider: Partial<LoggingProvider>): void {
  if (provider.cpuEventCollector) {
    cpuEventCollector = provider.cpuEventCollector
  }
  if (provider.cpuConsole) {
    cpuConsole = provider.cpuConsole
  }
  if (provider.cpuLogger) {
    cpuLogger = provider.cpuLogger
  }
  if (provider.captureCallSource) {
    captureCallSource = provider.captureCallSource
  }
}





