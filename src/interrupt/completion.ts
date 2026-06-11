/**
 * CompletionNotice 构建
 *
 * 独立文件的原因：把对全局 getISA() 的只读依赖隔离在 controller 之外，
 * controller 保持纯路由；将来 ISA 单例治理时本文件随大流迁移即可。
 */

import { getISA } from '../isa'
import { InstructionStatus } from '../types'
import type { QueuedInstruction } from '../types'
import type { ISADefinition } from '../isa/types'
import { resolveResourceAccesses } from '../utils/resources'
import type { CompletionNotice, CompletionStatus } from './types'

/**
 * 资源标识来自指令级缓存（与调度登记/锁释放是同一份），
 * ISA 未注册或提取函数抛错时为 []，通知链路不中断。
 */
function extractResourceIds(instruction: QueuedInstruction, isa: ISADefinition): string[] {
  return resolveResourceAccesses(instruction, isa[instruction.type]).map((access) => access.id)
}

function deriveStatus(instruction: QueuedInstruction, success: boolean): CompletionStatus {
  if (success) return 'committed'
  if (instruction.status === InstructionStatus.CANCELLED) return 'cancelled'
  return 'failed'
}

export function buildCompletionNotice(
  instruction: QueuedInstruction,
  success: boolean,
  isa: ISADefinition = getISA()
): CompletionNotice {
  const completedAt = instruction.timestamps.WB ?? Date.now()
  const startedAt = instruction.timestamps.IF ?? completedAt
  const status = deriveStatus(instruction, success)

  return {
    instructionId: instruction.id,
    instructionType: instruction.type,
    correlationId: instruction.context.correlationId,
    resourceIds: extractResourceIds(instruction, isa),
    status,
    source: instruction.context.source,
    completedAt,
    duration: completedAt - startedAt,
    payload: instruction.payload,
    result: status === 'committed' ? instruction.result : undefined,
    error: status === 'committed' ? undefined : instruction.error,
    tags: instruction.tags ?? [],
  }
}
