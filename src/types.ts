/**
 * CPU流水线核心类型定义
 */

import type { CallSource } from './logging/types'

/**
 * 流水线阶段
 */
export const PipelineStage = {
  IF: 'IF', // Instruction Fetch
  SCH: 'SCH', // Scheduler
  EX: 'EX', // Execute
  RES: 'RES', // Response
  WB: 'WB', // Write Back
  INT: 'INT', // Interrupt（中断系统事件，不属于指令五阶段）
} as const

export type PipelineStage = (typeof PipelineStage)[keyof typeof PipelineStage]

/**
 * 指令状态
 */
export const InstructionStatus = {
  PENDING: 'pending', // 在IF缓冲区等待调度
  ISSUED: 'issued', // 已发射到EX阶段
  EXECUTING: 'executing', // 正在执行
  RESPONDED: 'responded', // 已收到响应
  COMMITTED: 'committed', // 已提交完成
  FAILED: 'failed', // 执行失败
  CANCELLED: 'cancelled', // 被取消/丢弃（可能在任何阶段）
} as const

export type InstructionStatus = (typeof InstructionStatus)[keyof typeof InstructionStatus]

/**
 * 指令来源
 */
export type InstructionSource = 'user' | 'system' | 'test'

/**
 * 指令执行上下文
 */
export interface InstructionContext {
  /** 指令唯一ID */
  instructionId: string
  /** 关联ID（用于SSE去重等） */
  correlationId: string
  /** 时间戳 */
  timestamp: number
  /** 来源 */
  source: InstructionSource
  /** 重试次数 */
  retryCount: number
  /** 调用源（哪个文件哪一行发起的指令） */
  callSource?: CallSource
}

/**
 * dispatch 可选参数
 */
export interface DispatchOptions {
  /** 指令标签（用于批量取消/筛选） */
  tags?: string[]
  /**
   * 调用源信息（优先使用编译期注入）
   * 未提供时会在运行时 fallback 到 Error.stack 解析
   */
  callSource?: CallSource
}

/**
 * WB阶段执行信息
 */
export interface WriteBackExecution {
  /** 是否有commit函数 */
  hasCommit: boolean
  /** commit函数调用参数 */
  commitArgs?: {
    result: any
    payload: any
    context: InstructionContext
    optimisticSnapshot?: any
  }
  /** commit执行结果 */
  commitSuccess?: boolean
  /** commit错误信息 */
  commitError?: Error
  /** 是否执行了回滚 */
  rollbackExecuted?: boolean
  /** 回滚快照 */
  rollbackSnapshot?: any
  /** 回滚错误 */
  rollbackError?: Error
}

/**
 * 队列中的指令
 */
export interface QueuedInstruction<TPayload = any> {
  /** 指令ID */
  id: string
  /** 指令类型 */
  type: string
  /** 指令负载 */
  payload: TPayload
  /** 执行上下文 */
  context: InstructionContext
  /** 当前状态 */
  status: InstructionStatus
  /** 各阶段时间戳 */
  timestamps: {
    IF?: number
    SCH?: number
    EX?: number
    RES?: number
    WB?: number
  }
  /** 执行结果 */
  result?: any
  /** 错误信息 */
  error?: Error
  /** 乐观更新快照（用于回滚） */
  optimisticSnapshot?: any
  /** WB阶段执行详情 */
  writeBackExecution?: WriteBackExecution
  /** 是否已取消（用于 switchMap 策略） */
  cancelled?: boolean
  /** 取消原因 */
  cancelReason?: string
  /** 取消发生的阶段 */
  cancelledAt?: 'SCH' | 'EX' | 'RES'
  /** 用于取消网络请求 */
  abortController?: AbortController
  /** 指令标签 */
  tags?: string[]
  /**
   * @internal 归一化资源访问缓存。resourceIdentifier 全生命周期只调用一次，
   * 由 utils/resources.resolveResourceAccesses 填充；调度、释放、完成通知共用，
   * 保证登记与释放的资源集一致（非纯提取函数也不会导致锁泄漏）。
   */
  resolvedResources?: Array<{ id: string; mode: 'read' | 'write' }>
}
