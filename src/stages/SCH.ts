/**
 * SCH阶段：Scheduler（指令调度器）
 */

import type { QueuedInstruction } from '../types'
import { InstructionStatus } from '../types'
import type { SchedulingStrategy } from '../isa/types'
import { cancelInstruction } from '../utils/InstructionCancellation'
import { resolveResourceAccesses, type NormalizedResourceAccess } from '../utils/resources'
import { PipelineDeps } from '../deps'

export class SchedulerStage {
  private pendingQueue: QueuedInstruction[] = []
  private activeInstructions: Map<string, QueuedInstruction> = new Map()
  // 资源 -> 读写锁状态
  private resourceLocks: Map<string, ResourceLockState> = new Map()
  private maxConcurrency: number

  constructor(
    maxConcurrency: number = 10,
    private readonly deps: PipelineDeps = new PipelineDeps()
  ) {
    this.maxConcurrency = maxConcurrency
  }

  /**
   * 调度循环（tick）——单遍扫描 O(n)
   *
   * 同一 tick 的同步路径内锁只增不减（释放只发生在指令清理流程，不在 tick 栈上），
   * 被拒指令不可能因后续发射而变得可发射，所以无需重扫。
   * 遍历快照副本：issue() 会从 pendingQueue 中 splice，原地遍历会跳项。
   */
  tick(): void {
    for (const instruction of [...this.pendingQueue]) {
      if (this.canIssue(instruction)) {
        this.issue(instruction)
      }
    }
  }

  /**
   * 添加指令到调度队列
   */
  addInstruction(instruction: QueuedInstruction): void {
    this.pendingQueue.push(instruction)
  }

  /**
   * 剔除并返回 pending 队列中已被取消的指令（由 Pipeline 直接结算，
   * 不必等它们被发射后再走取消快路径——否则资源被占或流水线停止时 promise 永久悬挂）
   */
  drainCancelledPending(): QueuedInstruction[] {
    const cancelled = this.pendingQueue.filter((instruction) => instruction.cancelled)
    if (cancelled.length > 0) {
      this.pendingQueue = this.pendingQueue.filter((instruction) => !instruction.cancelled)
    }
    return cancelled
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
    const isa = this.deps.getISA()[instruction.type]
    const instructionStrategy = isa?.meta.schedulingStrategy
    const resourceAccesses = this.getResourceAccesses(instruction)

    // 如果有多个资源，使用第一个资源的策略
    const primaryResourceId = resourceAccesses[0]?.id
    if (!primaryResourceId) {
      return 'serial' // 默认
    }

    return this.deps.strategyRegistry.getStrategy(primaryResourceId, instructionStrategy)
  }

  /**
   * 发射指令
   */
  private issue(instruction: QueuedInstruction): void {
    const resourceAccesses = this.getResourceAccesses(instruction)

    // latest 策略：发射前取消同资源的旧 active 指令。
    // 取消是"发射"这个动作的副作用，不放在冲突检查里——检查必须保持纯函数
    // （否则 canIssue 在并发满时短路会让取消行为路径依赖）。
    if (this.getInstructionStrategy(instruction) === 'latest') {
      for (const resourceAccess of resourceAccesses) {
        this.cancelOldInstructions(resourceAccess.id, instruction.id)
      }
    }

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

    for (const resourceAccess of resourceAccesses) {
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

      // latest: 永不冲突；取消旧指令的副作用在 issue() 里执行（检查保持纯函数）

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
   * 获取指令的资源访问列表（读/写）——走指令级缓存，全生命周期只解析一次
   */
  private getResourceAccesses(instruction: QueuedInstruction): NormalizedResourceAccess[] {
    return resolveResourceAccesses(instruction, this.deps.getISA()[instruction.type])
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
    this.resourceLocks.clear()
  }
}

interface ResourceLockState {
  readers: Set<string>
  writers: Set<string>
}
