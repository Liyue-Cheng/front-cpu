/**
 * 中断系统类型定义
 *
 * 三条数据对应三个动词：
 * - InterruptEvent    —— 外部事件源 raise 进来的中断
 * - ISRRegistration   —— 应用 register 的中断服务程序（ISR）描述符
 * - CompletionNotice  —— Pipeline 在指令终态时 notify 给 ISR 的完成通知
 */

import type { InstructionSource } from '../types'

/**
 * 外部事件源 raise 进来的中断事件
 */
export interface InterruptEvent<TData = unknown> {
  /**
   * 中断类型，路由键。建议点分命名：'sse.task.updated'、'fs.doc.changed'。
   * ISR 通过 events 模式（支持后缀通配）声明匹配哪些 type。
   */
  type: string
  /** 事件负载，由事件源决定结构；ISR 侧用泛型收窄 */
  data: TData
  /** 事件源标识：'sse' | 'file-watcher' | ...，仅用于日志与调试，不参与路由 */
  source: string
  /**
   * 事件源携带的关联 ID（如 SSE 消息回传的 correlationId）。
   * ISR 做回声去重的主通道；事件源给不出就不填。
   */
  correlationId?: string
  /**
   * 事件涉及的资源标识（如 'task:123'）。
   * 与 ISA 的 resourceIdentifier 产出同一命名空间，ISR 做资源通道去重时使用。
   */
  resourceIds?: string[]
  /** 事件产生时间戳；raise 时未提供则由控制器补齐 */
  timestamp?: number
}

/** 指令终态 */
export type CompletionStatus = 'committed' | 'failed' | 'cancelled'

/**
 * 指令完成通知
 *
 * 发出时机：指令到达终态（WB 完成 / 失败 / 被取消）之后。
 * pipeline.reset() 强制 reject 的指令不发通知（它们从未到达终态）。
 *
 * 发给谁：instructionType 与 ISR 的 instructions 模式匹配的所有 ISR 的 onCompletion。
 */
export interface CompletionNotice {
  /** 指令 ID */
  instructionId: string
  /** 指令类型（ISA key），路由键 */
  instructionType: string
  /** 关联 ID —— 回声去重主通道，取自 context.correlationId */
  correlationId: string
  /**
   * 资源标识 —— 去重第二通道。
   * 发通知时由库调用 ISA[type].meta.resourceIdentifier(payload) 计算并归一化为 string[]；
   * ISA 未注册该指令或提取函数抛错时为 []（通知链路不因此中断）。
   */
  resourceIds: string[]
  /** 终态 */
  status: CompletionStatus
  /** 指令来源 */
  source: InstructionSource
  /** 终态时刻（WB 时间戳） */
  completedAt: number
  /** 从 IF 到终态的总耗时 ms */
  duration: number
  /** 指令负载（只读引用，供 ISR 提取业务键，请勿修改） */
  payload: unknown
  /** 成功时的执行结果 */
  result?: unknown
  /** 失败/取消时的错误 */
  error?: Error
  /** 指令标签 */
  tags: readonly string[]
}

/**
 * 中断服务程序（ISR）注册描述符
 */
export interface ISRRegistration<TData = unknown> {
  /**
   * ISR 唯一名称。重复注册同名 ISR 会替换旧的（与 ResourceStrategyRegistry 语义一致），
   * 同时也是日志中的标识。
   */
  name: string
  /**
   * 声明处理哪些中断类型，单个模式或模式数组（任一匹配即路由）：
   * - '*'                匹配全部
   * - 'sse.task.*'       前缀匹配
   * - 'sse.task.updated' 精确匹配
   */
  events: string | string[]
  /**
   * 中断到达回调。控制器在微任务中调用并做错误隔离：
   * 同步抛错或返回的 Promise reject 都只记日志，不影响其他 ISR、不影响事件源。
   */
  onInterrupt: (event: InterruptEvent<TData>) => void | Promise<void>
  /**
   * 可选：声明关心哪些指令类型的完成通知，模式语义同 events。
   * 未声明则永远收不到 CompletionNotice——完成通知是 opt-in 的。
   * 典型用法：'task.*' 表示本 ISR 想知道所有 task 指令何时落盘，以便建去重表。
   */
  instructions?: string | string[]
  /**
   * 可选：指令完成通知回调。声明了 instructions 才会被调用。
   * 同样在微任务中调用、同样错误隔离。
   */
  onCompletion?: (notice: CompletionNotice) => void
}
