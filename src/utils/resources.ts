/**
 * 资源访问解析（带指令级缓存）
 *
 * resourceIdentifier 的归一化结果缓存在指令对象上，全生命周期只计算一次——
 * 调度（issue/冲突检查）、释放（releaseInstruction）、完成通知（buildCompletionNotice）
 * 共用同一份结果。这保证了即使用户写了非纯的 resourceIdentifier，
 * 释放时也一定能拿到与登记时相同的资源集，锁不会泄漏。
 */

import type { QueuedInstruction } from '../types'
import type { InstructionDefinition, ResourceAccessMode } from '../isa/types'

export interface NormalizedResourceAccess {
  id: string
  mode: ResourceAccessMode
}

export function resolveResourceAccesses(
  instruction: QueuedInstruction,
  definition: InstructionDefinition | undefined
): NormalizedResourceAccess[] {
  if (instruction.resolvedResources) {
    return instruction.resolvedResources
  }

  let normalized: NormalizedResourceAccess[] = []

  if (definition) {
    try {
      const rawAccesses = definition.meta.resourceIdentifier(instruction.payload)
      const merged = new Map<string, ResourceAccessMode>()

      for (const rawAccess of rawAccesses) {
        const access =
          typeof rawAccess === 'string'
            ? { id: rawAccess, mode: 'write' as ResourceAccessMode }
            : { id: rawAccess.id, mode: (rawAccess.mode ?? 'write') as ResourceAccessMode }

        const existing = merged.get(access.id)
        if (!existing) {
          merged.set(access.id, access.mode)
        } else if (existing === 'read' && access.mode === 'write') {
          merged.set(access.id, 'write')
        }
      }

      normalized = Array.from(merged, ([id, mode]) => ({ id, mode }))
    } catch (err) {
      // 提取函数抛错按"无资源"处理并缓存——绝不能让它在 release/通知路径上再抛
      console.error(
        `[front-cpu] resourceIdentifier for "${instruction.type}" threw; treating as no resources:`,
        err
      )
      normalized = []
    }
  }

  instruction.resolvedResources = normalized
  return normalized
}
