/**
 * SCH阶段：Scheduler（指令调度器）
 */

import type { QueuedInstruction } from '../types'
import { InstructionStatus } from '../types'
import { getISA } from '../isa'
import type { ResourceAccessMode, SchedulingStrategy } from '../isa/types'
import { resourceStrategyRegistry } from '../scheduling/ResourceStrategyRegistry'
import { cancelInstruction } from '../utils/InstructionCancellation'

export class SchedulerStage {
  private pendingQueue: QueuedInstruction[] = []
  private activeInstructions: Map<string, QueuedInstruction> = new Map()
  // 资源 -> 调度策略映射
  private resourceStrategies: Map<string, SchedulingStrategy> = new Map()
  // 资源 -> 读写锁状态
  private resourceLocks: Map<string, ResourceLockState> = new Map()
  private maxConcurrency: number

  constructor(maxConcurrency: number = 10) {
    this.maxConcurrency = maxConcurrency
  }

  /**
   * 调度循环（tick）
   */
  tick(): void {
    // 🔥 边检查边发射，避免批量检查导致的竞态条件
    // 每发射一个指令，资源状态立即更新，下一个指令检查时会看到最新状态

    let issued = true
    while (issued) {
      issued = false

      for (const instruction of this.pendingQueue) {
        if (this.canIssue(instruction)) {
          this.issue(instruction)
          issued = true
          break // 跳出for循环，重新检查pending队列
        }
      }

      // 如果这轮没有发射任何指令，说明所有指令都被阻塞了，退出
    }
  }

  /**
   * 添加指令到调度队列
   */
  addInstruction(instruction: QueuedInstruction): void {
    this.pendingQueue.push(instruction)
  }

  /**
   * 判断指令是否可以发射
   */
  private canIssue(instruction: QueuedInstruction): boolean {
    // 检查并发数限制
    if (this.activeInstructions.size >= this.maxConcurrency) {
      return false
    }

    // 检查资源冲突（根据调度策略）
    if (this.hasResourceConflict(instruction)) {
      return false
    }

    return true
  }

  /**
   * 获取指令的调度策略
   */
  private getInstructionStrategy(instruction: QueuedInstruction): SchedulingStrategy {
    const ISA = getISA()
    const isa = ISA[instruction.type]
    const instructionStrategy = isa?.meta.schedulingStrategy
    const resourceAccesses = this.getResourceAccesses(instruction)
    
    // 如果有多个资源，使用第一个资源的策略
    const primaryResourceId = resourceAccesses[0]?.id
    if (!primaryResourceId) {
      return 'serial' // 默认
    }

    return resourceStrategyRegistry.getStrategy(primaryResourceId, instructionStrategy)
  }

  /**
   * 发射指令
   */
  private issue(instruction: QueuedInstruction): void {
    // 从pending队列移除
    const index = this.pendingQueue.indexOf(instruction)
    if (index !== -1) {
      this.pendingQueue.splice(index, 1)
    }

    // 标记为issued
    instruction.status = InstructionStatus.ISSUED
    instruction.timestamps.SCH = Date.now()

    // 加入active列表
    this.activeInstructions.set(instruction.id, instruction)

    // 记录资源的活跃指令
    const resourceAccesses = this.getResourceAccesses(instruction)
    const strategy = this.getInstructionStrategy(instruction)
    
    for (const resourceAccess of resourceAccesses) {
      // 记录策略
      this.resourceStrategies.set(resourceAccess.id, strategy)
      
      // 记录读写锁
      const lockState = this.getOrCreateResourceLock(resourceAccess.id)
      if (resourceAccess.mode === 'read') {
        lockState.readers.add(instruction.id)
      } else {
        lockState.writers.add(instruction.id)
      }
    }
  }

  /**
   * 检测资源冲突（根据调度策略）
   */
  private hasResourceConflict(instruction: QueuedInstruction): boolean {
    const resourceAccesses = this.getResourceAccesses(instruction)
    const strategy = this.getInstructionStrategy(instruction)

    for (const resourceAccess of resourceAccesses) {
      const lockState = this.resourceLocks.get(resourceAccess.id)
      const hasActive =
        !!lockState && (lockState.readers.size > 0 || lockState.writers.size > 0)

      // out-of-order: 允许并发，不冲突
      if (strategy === 'out-of-order') {
        continue
      }

      // latest: 不冲突，但会取消旧指令（保留最新）
      if (strategy === 'latest' && hasActive) {
        this.cancelOldInstructions(resourceAccess.id, instruction.id)
      }

      // serial: 如果有活跃指令，则冲突（串行执行）
      if (strategy === 'serial' && hasActive) {
        return true
      }

      // read-write: 读共享、写互斥
      if (strategy === 'read-write' && lockState) {
        if (resourceAccess.mode === 'read') {
          if (lockState.writers.size > 0) {
            return true
          }
        } else {
          if (lockState.writers.size > 0 || lockState.readers.size > 0) {
            return true
          }
        }
      }
    }

    return false
  }

  /**
   * 取消旧指令（latest 策略）
   */
  private cancelOldInstructions(resourceId: string, newInstructionId: string): void {
    const lockState = this.resourceLocks.get(resourceId)
    if (!lockState) return

    const activeInstructionIds = new Set<string>([
      ...lockState.readers,
      ...lockState.writers,
    ])
    
    for (const oldInstructionId of activeInstructionIds) {
      const oldInstruction = this.activeInstructions.get(oldInstructionId)
      if (oldInstruction && oldInstructionId !== newInstructionId) {
        // 使用统一的取消机制
        cancelInstruction(
          oldInstruction,
          `Cancelled by latest strategy: new instruction ${newInstructionId}`,
          'SCH'
        )
      }
    }
  }

  /**
   * 从payload中提取资源访问列表（读/写）
   */
  private getResourceAccesses(instruction: QueuedInstruction): NormalizedResourceAccess[] {
    const ISA = getISA()
    const isa = ISA[instruction.type]
    if (!isa) {
      return []
    }

    const rawAccesses = isa.meta.resourceIdentifier(instruction.payload)
    const merged = new Map<string, ResourceAccessMode>()

    for (const rawAccess of rawAccesses) {
      const normalized =
        typeof rawAccess === 'string'
          ? { id: rawAccess, mode: 'write' as ResourceAccessMode }
          : {
              id: rawAccess.id,
              mode: (rawAccess.mode ?? 'write') as ResourceAccessMode,
            }

      const existing = merged.get(normalized.id)
      if (!existing) {
        merged.set(normalized.id, normalized.mode)
        continue
      }

      if (existing === 'read' && normalized.mode === 'write') {
        merged.set(normalized.id, 'write')
      }
    }

    return Array.from(merged, ([id, mode]) => ({ id, mode }))
  }

  /**
   * 获取或创建资源读写锁
   */
  private getOrCreateResourceLock(resourceId: string): ResourceLockState {
    let lockState = this.resourceLocks.get(resourceId)
    if (!lockState) {
      lockState = {
        readers: new Set<string>(),
        writers: new Set<string>(),
      }
      this.resourceLocks.set(resourceId, lockState)
    }
    return lockState
  }

  /**
   * 释放指令占用的资源
   */
  releaseInstruction(instructionId: string): void {
    const instruction = this.activeInstructions.get(instructionId)
    if (!instruction) return

    // 释放资源的活跃指令记录
    const resourceAccesses = this.getResourceAccesses(instruction)
    for (const resourceAccess of resourceAccesses) {
      const lockState = this.resourceLocks.get(resourceAccess.id)
      if (!lockState) {
        continue
      }

      if (resourceAccess.mode === 'read') {
        lockState.readers.delete(instructionId)
      } else {
        lockState.writers.delete(instructionId)
        }
        
        // 如果该资源没有活跃指令了，清理记录
      if (lockState.readers.size === 0 && lockState.writers.size === 0) {
        this.resourceLocks.delete(resourceAccess.id)
        this.resourceStrategies.delete(resourceAccess.id)
      }
    }

    // 从active列表移除
    this.activeInstructions.delete(instructionId)
  }

  /**
   * 获取pending队列（用于调试）
   */
  getPendingQueue(): QueuedInstruction[] {
    return [...this.pendingQueue]
  }

  /**
   * 获取正在执行的指令列表（用于调试）
   */
  getActiveInstructions(): QueuedInstruction[] {
    return Array.from(this.activeInstructions.values())
  }

  /**
   * 获取pending队列大小
   */
  getPendingQueueSize(): number {
    return this.pendingQueue.length
  }

  /**
   * 获取活跃指令数量
   */
  getActiveCount(): number {
    return this.activeInstructions.size
  }

  /**
   * 获取所有待处理指令
   */
  getPendingInstructions(): QueuedInstruction[] {
    return [...this.pendingQueue]
  }

  /**
   * 清空调度器
   */
  clear(): void {
    this.pendingQueue = []
    this.activeInstructions.clear()
    this.resourceStrategies.clear()
    this.resourceLocks.clear()
  }
}

interface ResourceLockState {
  readers: Set<string>
  writers: Set<string>
}

interface NormalizedResourceAccess {
  id: string
  mode: ResourceAccessMode
}
