/**
 * 中断系统
 *
 * raise（外部源递交）→ InterruptController（按注册表路由）→ ISR（执行）；
 * Pipeline 在指令终态时通过 notify 把 CompletionNotice 送达声明了关心的 ISR。
 * 去重不在控制器里——EchoSuppressor 是给 ISR 用的可选工具。
 */

export { InterruptController } from './InterruptController'
export { EchoSuppressor } from './EchoSuppressor'
export type { EchoSuppressorOptions } from './EchoSuppressor'
export { buildCompletionNotice } from './completion'
export { createLoggedEchoSuppressor } from './loggedEchoSuppressor'
export type {
  InterruptEvent,
  ISRRegistration,
  CompletionNotice,
  CompletionStatus,
} from './types'
