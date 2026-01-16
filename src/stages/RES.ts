/**
 * RES阶段：Response（响应处理）
 */

import type { QueuedInstruction } from '../types'
import { InstructionStatus } from '../types'
import { isInstructionCancelled } from '../utils/InstructionCancellation'

export class ResponseStage {
  /**
   * 处理网络响应
   * 
   * @returns success: 是否成功, shouldRetry: 是否需要重试, discarded: 是否被丢弃
   */
  processResponse(
    instruction: QueuedInstruction,
    error?: Error
  ): { success: boolean; shouldRetry: boolean; discarded?: boolean } {
    // 标记RES阶段时间戳
    instruction.timestamps.RES = Date.now()

    // 🔥 检查指令是否已被取消（可能在 SCH 或 EX 阶段被取消）
    if (isInstructionCancelled(instruction)) {
      // 保持 CANCELLED 状态，不要改为 FAILED
      // instruction.status 已经是 CANCELLED
      
      // 返回 discarded 标志
      return { 
        success: false, 
        shouldRetry: false,
        discarded: true 
      }
    }

    if (error) {
      // 失败处理（简化版：不实现重试）
      instruction.status = InstructionStatus.FAILED
      instruction.error = error
      return { success: false, shouldRetry: false }
    }

    // 成功
    instruction.status = InstructionStatus.RESPONDED
    return { success: true, shouldRetry: false }
  }
}
