/**
 * 指令取消管理器
 * 
 * 提供统一的指令取消机制，可以在任何阶段取消指令
 */

import type { QueuedInstruction } from '../types'
import { InstructionStatus } from '../types'

/**
 * 取消指令
 * 
 * @param instruction 要取消的指令
 * @param reason 取消原因
 * @param stage 取消发生的阶段
 */
export function cancelInstruction(
  instruction: QueuedInstruction,
  reason: string,
  stage: 'SCH' | 'EX' | 'RES'
): void {
  // 标记为已取消
  instruction.cancelled = true
  instruction.cancelReason = reason
  instruction.cancelledAt = stage
  instruction.status = InstructionStatus.CANCELLED

  // 设置错误信息
  instruction.error = new Error(`[${stage}] ${reason}`)
  
  // 🔥 实际取消网络请求
  if (instruction.abortController && !instruction.abortController.signal.aborted) {
    instruction.abortController.abort(instruction.cancelReason)
  }
}

/**
 * 检查指令是否已被取消
 */
export function isInstructionCancelled(instruction: QueuedInstruction): boolean {
  return instruction.cancelled === true || instruction.status === InstructionStatus.CANCELLED
}

/**
 * 获取取消信息（用于日志）
 */
export function getCancellationInfo(instruction: QueuedInstruction): {
  cancelled: boolean
  reason?: string
  stage?: string
} {
  return {
    cancelled: isInstructionCancelled(instruction),
    reason: instruction.cancelReason,
    stage: instruction.cancelledAt,
  }
}

/**
 * 批量取消指令（用于 switchMap 等场景）
 */
export function cancelInstructions(
  instructions: QueuedInstruction[],
  reason: string,
  stage: 'SCH' | 'EX' | 'RES'
): void {
  for (const instruction of instructions) {
    if (!isInstructionCancelled(instruction)) {
      cancelInstruction(instruction, reason, stage)
    }
  }
}

