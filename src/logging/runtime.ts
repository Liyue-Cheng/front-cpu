import type { QueuedInstruction } from '../types'
import type { CallSource } from './types'

export interface CPUEventCollectorLike {
  onInstructionCreated: (instruction: QueuedInstruction) => void
  onInstructionCommitted: (instruction: QueuedInstruction) => void
  onInstructionCancelled: (instruction: QueuedInstruction) => void
  onInstructionFailed: (instruction: QueuedInstruction, error: Error) => void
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





