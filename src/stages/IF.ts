/**
 * IF阶段：Instruction Fetch（指令获取）
 *
 * 解耦版：CorrelationId 生成器经 PipelineDeps 解析（实例优先、全局兜底）
 */

import type { InstructionSource, QueuedInstruction } from '../types'
import { InstructionStatus } from '../types'
import type { CallSource } from '../logging/types'
import { PipelineDeps } from '../deps'

// 兼容导出：全局设置入口移到 globals.ts，原导入路径继续可用
export { setCorrelationIdGenerator } from '../globals'

export class InstructionFetchStage {
  private buffer: QueuedInstruction[] = []
  private idCounter = 0

  constructor(private readonly deps: PipelineDeps = new PipelineDeps()) {}

  /**
   * 获取指令（从组件发射的指令）
   */
  fetchInstruction<TPayload>(
    type: string,
    payload: TPayload,
    source: InstructionSource = 'user',
    callSource?: CallSource,
    tags?: string[]
  ): QueuedInstruction<TPayload> {
    const correlationIdGenerator = this.deps.correlationIdGenerator
    if (!correlationIdGenerator) {
      throw new Error('CorrelationIdGenerator未初始化，请先调用setCorrelationIdGenerator()')
    }

    const instructionId = `instr-${Date.now()}-${++this.idCounter}`
    const correlationId = correlationIdGenerator.generate()

    const instruction: QueuedInstruction<TPayload> = {
      id: instructionId,
      type,
      payload,
      context: {
        instructionId,
        correlationId,
        timestamp: Date.now(),
        source,
        retryCount: 0,
        callSource, // 🔍 存储调用源信息
      },
      status: InstructionStatus.PENDING,
      timestamps: {
        IF: Date.now(),
      },
      abortController: new AbortController(),
      tags: tags || [],
    }

    // 注意：不再放入 buffer。指令由 dispatch 直接送入 SCH，buffer 从无消费方，
    // 入队只会让指令永久驻留（内存泄漏）。buffer API 保留为兼容壳，恒为空。
    return instruction
  }

  /**
   * 将指令放入IF缓冲区
   */
  enqueue(instruction: QueuedInstruction): void {
    this.buffer.push(instruction)
  }

  /**
   * 从缓冲区取出指令（供调度器使用）
   */
  dequeue(): QueuedInstruction | undefined {
    return this.buffer.shift()
  }

  /**
   * 获取缓冲区内容（用于调试）
   */
  getBuffer(): QueuedInstruction[] {
    return [...this.buffer]
  }

  /**
   * 获取缓冲区大小
   */
  getBufferSize(): number {
    return this.buffer.length
  }

  /**
   * 清空缓冲区
   */
  clear(): void {
    this.buffer = []
  }
}
