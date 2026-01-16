/**
 * 资源调度策略类型定义
 */

/**
 * 资源调度策略
 * 
 * - out-of-order: 允许并发执行，不会阻塞或取消其他指令（乱序执行）
 *   适用场景：读操作、独立的并发任务
 * 
 * - serial: 串行执行，等待前一个指令完成后再执行下一个（顺序执行）
 *   适用场景：写操作、需要保证顺序的操作
 * 
 * - latest: 取消旧的，只保留最新的指令，先发后至的响应会被丢弃（保留最新）
 *   适用场景：搜索、自动保存、实时预览等
 *
 * - read-write: 读共享、写互斥（读可并发，写需要独占）
 *   适用场景：读多写少、详情读取 + 编辑写入
 */
export type SchedulingStrategy = 'out-of-order' | 'serial' | 'latest' | 'read-write'

/**
 * 资源策略配置
 */
export interface ResourceStrategyConfig {
  /** 资源模式（支持通配符，如 "task:*", "search:*"） */
  pattern: string
  /** 调度策略 */
  strategy: SchedulingStrategy
  /** 描述 */
  description?: string
}

/**
 * 调度策略上下文
 */
export interface StrategyContext {
  /** 指令ID */
  instructionId: string
  /** 资源ID */
  resourceId: string
  /** 当前策略 */
  strategy: SchedulingStrategy
  /** 是否被取消 */
  cancelled: boolean
}

