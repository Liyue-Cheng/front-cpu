/**
 * 中断系统
 *
 * raise（外部源递交）→ InterruptController（按注册表路由）→ ISR（执行）；
 * Pipeline 在指令终态时通过 notify 把 CompletionNotice 送达声明了关心的 ISR。
 *
 * 去重不在控制器里，库也不提供任何去重工具——去重是 ISR 内项目特定的业务逻辑，
 * 且不应包含启发式：每个项目都有自己的精确判据（服务端回传的 correlationId、
 * 与内存状态的内容比对等），用确定性的判据，不用时间窗口猜。
 */

export { InterruptController } from './InterruptController'
export { buildCompletionNotice } from './completion'
export type {
  InterruptEvent,
  ISRRegistration,
  CompletionNotice,
  CompletionStatus,
} from './types'
