/**
 * CPU 控制台打印系统
 *
 * 职责：
 * 1. 实时打印指令执行过程
 * 2. 美观的彩色输出
 * 3. 分级别控制详细程度
 * 4. 可折叠的详细信息
 */

import type { QueuedInstruction } from '../types'
import { ConsoleLevel } from './types'
import { formatCallSourceShort } from './stack-parser'
import {
  createCPUConsoleTranslator,
  type CPUConsoleLocale,
  type CPUConsoleTranslate,
} from './console-i18n'

/**
 * localStorage 安全访问（非浏览器环境 / 隐私模式下 localStorage 不存在或抛错，
 * 不能让 import front-cpu/debug 直接崩溃）
 */
const safeStorage = {
  get(key: string): string | null {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    } catch {
      return null
    }
  },
  set(key: string, value: string): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
    } catch {
      // 静默：存不了设置不影响功能
    }
  },
}

export class CPUConsole {
  private enabled: boolean = true
  private level: ConsoleLevel = ConsoleLevel.NORMAL
  private filter: Set<string> = new Set() // 指令类型过滤
  private locale: CPUConsoleLocale = this.getDefaultLocale()
  private translator: CPUConsoleTranslate = createCPUConsoleTranslator(this.locale)

  constructor() {
    this.loadSettings()
  }

  /**
   * 设置语言（en / zh-CN）
   */
  setLocale(locale: CPUConsoleLocale): void {
    this.locale = locale
    this.translator = createCPUConsoleTranslator(locale)
    safeStorage.set('cpu-console-locale', locale)
  }

  /**
   * 自定义翻译函数（不依赖任何 i18n 框架）
   */
  setI18nTranslator(t: CPUConsoleTranslate): void {
    this.translator = t
  }

  getLocale(): CPUConsoleLocale {
    return this.locale
  }

  /**
   * 加载设置
   */
  private loadSettings(): void {
    const savedLevel = safeStorage.get('cpu-console-level')
    if (savedLevel) {
      this.level = parseInt(savedLevel) as ConsoleLevel
    }

    const savedFilter = safeStorage.get('cpu-console-filter')
    if (savedFilter) {
      try {
        const types = JSON.parse(savedFilter)
        this.filter = new Set(types)
      } catch (e) {
        // 忽略解析错误
      }
    }

    const savedLocale = safeStorage.get('cpu-console-locale') as CPUConsoleLocale | null
    // 兼容旧值：bilingual 直接回落到 zh-CN
    if (savedLocale === 'en' || savedLocale === 'zh-CN') {
      this.locale = savedLocale
      this.translator = createCPUConsoleTranslator(savedLocale)
    } else if ((savedLocale as any) === 'bilingual') {
      this.locale = 'zh-CN'
      this.translator = createCPUConsoleTranslator('zh-CN')
    }
  }

  private t(key: Parameters<CPUConsoleTranslate>[0], params?: Parameters<CPUConsoleTranslate>[1]): string {
    return this.translator(key as any, params)
  }

  private getDefaultLocale(): CPUConsoleLocale {
    // 默认策略：中文环境输出中文，否则英文
    if (typeof navigator !== 'undefined') {
      const lang = navigator.language || ''
      if (lang.toLowerCase().startsWith('zh')) return 'zh-CN'
    }
    return 'en'
  }

  /**
   * 配置方法
   */
  setLevel(level: ConsoleLevel): void {
    this.level = level
    safeStorage.set('cpu-console-level', level.toString())
  }

  setFilter(types: string[]): void {
    this.filter = new Set(types)
    safeStorage.set('cpu-console-filter', JSON.stringify(types))
  }

  enable(): void {
    this.enabled = true
  }

  disable(): void {
    this.enabled = false
  }

  getLevel(): ConsoleLevel {
    return this.level
  }

  // ==================== 打印方法 ====================

  /**
   * 指令创建
   */
  onInstructionCreated(instruction: QueuedInstruction): void {
    if (!this.shouldPrint(instruction.type)) return

    if (this.level >= ConsoleLevel.NORMAL) {
      // 🔍 格式化调用源信息
      const callSourceInfo = instruction.context.callSource
        ? ` %c📍 ${formatCallSourceShort(instruction.context.callSource)}`
        : ''

      // 🎯 使用与指令成功一致的分组格式
      console.groupCollapsed(
        `%c[${this.t('instruction.created')}] %c${this.formatTime()} %c${instruction.type}%c${callSourceInfo}`,
        'color: #3b82f6; font-weight: bold',
        'color: #666; font-size: 11px',
        'color: #3b82f6; font-weight: bold; background: #3b82f615; padding: 2px 6px; border-radius: 3px',
        'color: #3b82f6',
        ...(callSourceInfo ? ['color: #8b5cf6; font-weight: bold'] : [])
      )

      // 🔥 显示指令基本信息
      console.log(`%c📋 ${this.t('label.instructionInfo')}`, 'color: #3b82f6; font-weight: bold')
      console.table({
        'Instruction ID': instruction.id,
        'Correlation ID': instruction.context.correlationId,
        'Type': instruction.type,
        'Status': instruction.status,
        'Source': instruction.context.source,
        'Retry Count': instruction.context.retryCount,
      })

      // 🔥 显示指令参数
      if (this.level >= ConsoleLevel.DEBUG) {
        console.log(`%c📝 ${this.t('label.payload')}`, 'color: #3b82f6; font-weight: bold')
        console.log(instruction.payload)
      } else {
        console.log(`%c📝 ${this.t('label.payloadDebugOnly')}`, 'color: #666; font-style: italic')
      }

      // 🔥 显示调用源详情
      if (instruction.context.callSource && this.level >= ConsoleLevel.VERBOSE) {
        console.log(`%c📍 ${this.t('label.callSourceDetails')}`, 'color: #8b5cf6; font-weight: bold')
        console.table({
          'File': instruction.context.callSource.file,
          'Line': instruction.context.callSource.line,
          'Column': instruction.context.callSource.column,
          'Function': instruction.context.callSource.function || 'N/A',
        })
      }

      console.groupEnd()
    }
  }

  /**
   * 指令成功
   */
  onInstructionSuccess(instruction: QueuedInstruction, duration: number): void {
    if (!this.shouldPrint(instruction.type)) return

    // 🔍 格式化调用源信息
    const callSourceInfo = instruction.context.callSource
      ? ` %c📍 ${formatCallSourceShort(instruction.context.callSource)}`
      : ''

    // 🎯 核心：折叠分组，方便查看
    console.groupCollapsed(
      `%c[${this.t('instruction.success')}] %c${this.formatTime()} %c${instruction.type}%c %c${duration}ms${callSourceInfo}`,
      'color: #10b981; font-weight: bold',
      'color: #666; font-size: 11px',
      'color: #10b981; font-weight: bold; background: #10b98115; padding: 2px 6px; border-radius: 3px',
      'color: #10b981',
      'color: #10b981; font-weight: bold',
      ...(callSourceInfo ? ['color: #8b5cf6; font-weight: bold'] : [])
    )

    // 🔥 显示指令输入参数
    if (this.level >= ConsoleLevel.NORMAL) {
      console.log(`%c📝 ${this.t('label.payload')}`, 'color: #3b82f6; font-weight: bold')
      console.log(instruction.payload)
    }

    // 🔥 显示后端返回结果
    if (instruction.result && this.level >= ConsoleLevel.NORMAL) {
      console.log(`%c📥 ${this.t('label.backendResult')}`, 'color: #10b981; font-weight: bold')
      console.log(instruction.result)
    }

    // 🔥 显示WB阶段真实执行内容
    if (this.level >= ConsoleLevel.VERBOSE && instruction.writeBackExecution) {
      const wbExec = instruction.writeBackExecution
      console.log(`%c💾 ${this.t('label.wbExecution')}`, 'color: #8b5cf6; font-weight: bold')

      if (wbExec.hasCommit) {
        if (wbExec.commitSuccess === true) {
          console.log(`  ${this.t('wb.commitOk')}`)
          console.log(`  ${this.t('wb.commitArgs')}`, wbExec.commitArgs)
        } else if (wbExec.commitSuccess === false) {
          console.log(`  ${this.t('wb.commitFail')}`)
          console.log(`  ${this.t('wb.commitArgs')}`, wbExec.commitArgs)
          console.log(`  ${this.t('wb.commitError')}`, wbExec.commitError)
        } else {
          console.log(`  ${this.t('wb.commitUnknown')}`)
        }
      } else {
        console.log(`  ${this.t('wb.noCommit')}`)
      }

      if (wbExec.rollbackExecuted) {
        console.log(`  ${this.t('wb.rollbackExecuted')}`)
        console.log(`  ${this.t('wb.rollbackSnapshot')}`, wbExec.rollbackSnapshot)
        if (wbExec.rollbackError) {
          console.log(`  ${this.t('wb.rollbackError')}`, wbExec.rollbackError)
        }
      }

      // 显示中断处理器注册（成功时）
      if (instruction.status === 'committed') {
        console.log(`  ${this.t('wb.interruptRegistered')}`)
      }
    }

    // 显示流水线阶段
    if (this.level >= ConsoleLevel.VERBOSE) {
      this.printPipelineStages(instruction)
    }

    // 显示详细信息
    if (this.level >= ConsoleLevel.DEBUG) {
      this.printInstructionDetails(instruction)
    }

    console.groupEnd()
  }

  /**
   * 指令被取消
   */
  onInstructionCancelled(instruction: QueuedInstruction, duration: number): void {
    if (!this.shouldPrint(instruction.type)) return

    // 🔍 格式化调用源信息
    const callSourceInfo = instruction.context.callSource
      ? ` %c📍 ${formatCallSourceShort(instruction.context.callSource)}`
      : ''

    // 使用橙色表示取消（不同于红色的失败）
    console.groupCollapsed(
      `%c[${this.t('instruction.cancelled')}] %c${this.formatTime()} %c${instruction.type}%c %c${duration}ms${callSourceInfo}`,
      'color: #f59e0b; font-weight: bold',
      'color: #666; font-size: 11px',
      'color: #f59e0b; font-weight: bold; background: #f59e0b15; padding: 2px 6px; border-radius: 3px',
      'color: #f59e0b',
      'color: #f59e0b; font-weight: bold',
      ...(callSourceInfo ? ['color: #8b5cf6; font-weight: bold'] : [])
    )

    // 显示取消原因
    console.warn(
      `%c${this.t('label.reason')} ${instruction.cancelReason || this.t('common.unknownReason')}`,
      'color: #f59e0b; font-weight: bold'
    )

    // 显示取消阶段
    if (instruction.cancelledAt) {
      console.log(
        `%c🔸 ${this.t('label.cancelStage')} ${instruction.cancelledAt}`,
        'color: #f59e0b'
      )
    }

    // 🔥 显示指令输入参数
    if (this.level >= ConsoleLevel.NORMAL) {
      console.log(`%c📝 ${this.t('label.payload')}`, 'color: #3b82f6; font-weight: bold')
      console.log(instruction.payload)
    }

    // 显示流水线阶段
    if (this.level >= ConsoleLevel.VERBOSE) {
      this.printPipelineStages(instruction)
    }

    console.groupEnd()
  }

  /**
   * 指令失败
   */
  onInstructionFailure(instruction: QueuedInstruction, error: Error, duration: number): void {
    if (!this.shouldPrint(instruction.type)) return

    // 🔍 格式化调用源信息
    const callSourceInfo = instruction.context.callSource
      ? ` %c📍 ${formatCallSourceShort(instruction.context.callSource)}`
      : ''

    // 🔥 失败时自动展开，方便排查
    console.group(
      `%c[${this.t('instruction.failed')}] %c${this.formatTime()} %c${instruction.type}%c %c${duration}ms${callSourceInfo}`,
      'color: #ef4444; font-weight: bold',
      'color: #666; font-size: 11px',
      'color: #ef4444; font-weight: bold; background: #ef444415; padding: 2px 6px; border-radius: 3px',
      'color: #ef4444',
      'color: #ef4444; font-weight: bold',
      ...(callSourceInfo ? ['color: #8b5cf6; font-weight: bold'] : [])
    )

    // 显示错误信息
    console.error(`%c${this.t('label.reason')} ${error.message}`, 'color: #ef4444; font-weight: bold')

    // 🔥 显示指令输入参数
    if (this.level >= ConsoleLevel.NORMAL) {
      console.log(`%c📝 ${this.t('label.payload')}`, 'color: #3b82f6; font-weight: bold')
      console.log(instruction.payload)
    }

    // 显示是否回滚
    if (instruction.optimisticSnapshot) {
      console.log(`%c🔄 ${this.t('optimistic.rolledBack')}`, 'color: #f59e0b; font-weight: bold')
    }

    // 显示流水线阶段
    if (this.level >= ConsoleLevel.VERBOSE) {
      this.printPipelineStages(instruction)
    }

    // 显示详细信息
    if (this.level >= ConsoleLevel.VERBOSE) {
      this.printInstructionDetails(instruction)
      console.error('Error Stack:', error.stack)
    }

    // 🔥 智能建议
    this.printSuggestions(instruction, error)

    console.groupEnd()
  }

  /**
   * 乐观更新应用
   */
  onOptimisticApplied(instruction: QueuedInstruction): void {
    if (!this.shouldPrint(instruction.type)) return

    if (this.level >= ConsoleLevel.VERBOSE) {
      // 🔍 格式化调用源信息
      const callSourceInfo = instruction.context.callSource
        ? ` %c📍 ${formatCallSourceShort(instruction.context.callSource)}`
        : ''

      console.groupCollapsed(
        `%c[${this.t('optimistic.applied')}] %c${this.formatTime()} %c${instruction.type}%c${callSourceInfo}`,
        'color: #8b5cf6; font-weight: bold',
        'color: #666; font-size: 11px',
        'color: #8b5cf6; font-weight: bold; background: #8b5cf615; padding: 2px 6px; border-radius: 3px',
        'color: #8b5cf6',
        ...(callSourceInfo ? ['color: #8b5cf6; font-weight: bold'] : [])
      )

      // 显示乐观更新的 payload
      if (this.level >= ConsoleLevel.DEBUG) {
        console.log(`%c📝 ${this.t('label.payload')}`, 'color: #8b5cf6; font-weight: bold')
        console.log(instruction.payload)
      }

      // 显示快照信息
      if (instruction.optimisticSnapshot) {
        console.log(`%c💾 ${this.t('label.snapshotSaved')}`, 'color: #10b981; font-size: 11px')
      }

      console.groupEnd()
    }
  }

  /**
   * 乐观更新回滚
   */
  onOptimisticRolledBack(instruction: QueuedInstruction, reason: string): void {
    if (!this.shouldPrint(instruction.type)) return

    // 回滚是重要事件，总是显示
    if (this.level >= ConsoleLevel.MINIMAL) {
      // 🔍 格式化调用源信息
      const callSourceInfo = instruction.context.callSource
        ? ` %c📍 ${formatCallSourceShort(instruction.context.callSource)}`
        : ''

      // 🔥 回滚重要，使用展开分组便于立即查看
      console.group(
        `%c[${this.t('optimistic.rolledBack')}] %c${this.formatTime()} %c${instruction.type}%c${callSourceInfo}`,
        'color: #f59e0b; font-weight: bold',
        'color: #666; font-size: 11px',
        'color: #f59e0b; font-weight: bold; background: #f59e0b15; padding: 2px 6px; border-radius: 3px',
        'color: #f59e0b',
        ...(callSourceInfo ? ['color: #8b5cf6; font-weight: bold'] : [])
      )

      // 显示回滚原因
      console.log(`%c⚠️ ${this.t('label.rollbackReason')}`, 'color: #f59e0b; font-weight: bold')
      console.log(reason)

      // 显示指令信息
      console.log(`%c📋 ${this.t('label.instructionInfo')}`, 'color: #f59e0b; font-weight: bold')
      console.table({
        'Instruction ID': instruction.id,
        'Correlation ID': instruction.context.correlationId,
        'Type': instruction.type,
      })

      console.groupEnd()
    }
  }

  /**
   * 资源冲突
   */
  onSchedulerConflict(
    instruction: QueuedInstruction,
    conflictingWith: string[],
    waitTime: number
  ): void {
    if (!this.shouldPrint(instruction.type)) return

    if (this.level >= ConsoleLevel.VERBOSE) {
      console.log(`%c  ⏳ ${this.formatTime()} ${this.t('scheduler.conflictWait', { waitTime })}`, 'color: #f59e0b', {
        instructionId: instruction.id,
        conflictingWith,
      })
    }
  }

  /**
   * 网络请求
   */
  onNetworkRequest(instruction: QueuedInstruction, method: string, url: string): void {
    if (!this.shouldPrint(instruction.type)) return

    if (this.level >= ConsoleLevel.DEBUG) {
      console.log(`%c  🌐 ${this.formatTime()} ${method} ${url}`, 'color: #06b6d4', {
        instructionId: instruction.id,
        correlationId: instruction.context.correlationId,
      })
    }
  }

  /**
   * 网络响应
   */
  onNetworkResponse(instruction: QueuedInstruction, status: number, latency: number): void {
    if (!this.shouldPrint(instruction.type)) return

    if (this.level >= ConsoleLevel.DEBUG) {
      const statusColor = status >= 200 && status < 300 ? '#10b981' : '#ef4444'
      console.log(
        `%c  ← ${this.formatTime()} HTTP ${status} (${latency}ms)`,
        `color: ${statusColor}`,
        {
          instructionId: instruction.id,
        }
      )
    }
  }

  // ==================== 中断系统 ====================
  // 过滤器复用指令类型过滤：中断以其事件类型（如 'fs.doc.changed'）参与 filter。

  /**
   * ISR 注册（VERBOSE 级别）
   */
  onInterruptRegistered(name: string, eventPatterns: string[], instructionPatterns?: string[]): void {
    if (!this.enabled || this.level < ConsoleLevel.VERBOSE) return

    console.groupCollapsed(
      `%c[${this.t('interrupt.registered')}] %c${this.formatTime()} %c${name}`,
      'color: #06b6d4; font-weight: bold',
      'color: #666; font-size: 11px',
      'color: #06b6d4; font-weight: bold; background: #06b6d415; padding: 2px 6px; border-radius: 3px'
    )
    console.table({
      [this.t('label.isrName')]: name,
      [this.t('label.eventPatterns')]: eventPatterns.join(', '),
      [this.t('label.instructionPatterns')]: instructionPatterns?.join(', ') || '—',
    })
    console.groupEnd()
  }

  /**
   * 中断分发（NORMAL 级别；伪中断升格为 MINIMAL 且用警告色）
   */
  onInterruptDispatched(
    eventType: string,
    source: string,
    matchedISRs: string[],
    info?: { correlationId?: string; resourceIds?: string[] }
  ): void {
    if (!this.shouldPrint(eventType)) return

    const spurious = matchedISRs.length === 0

    if (spurious) {
      // 伪中断是配置问题的信号，MINIMAL 级别即显示
      if (this.level < ConsoleLevel.MINIMAL) return
      console.group(
        `%c[${this.t('interrupt.spurious')}] %c${this.formatTime()} %c${eventType}%c ← ${source}`,
        'color: #f59e0b; font-weight: bold',
        'color: #666; font-size: 11px',
        'color: #f59e0b; font-weight: bold; background: #f59e0b15; padding: 2px 6px; border-radius: 3px',
        'color: #f59e0b'
      )
      console.warn(`%c⚠️ ${this.t('interrupt.spuriousHint')}`, 'color: #f59e0b')
      console.groupEnd()
      return
    }

    if (this.level < ConsoleLevel.NORMAL) return

    console.groupCollapsed(
      `%c[${this.t('interrupt.dispatched')}] %c${this.formatTime()} %c${eventType}%c ← ${source} → ${matchedISRs.length} ISR`,
      'color: #06b6d4; font-weight: bold',
      'color: #666; font-size: 11px',
      'color: #06b6d4; font-weight: bold; background: #06b6d415; padding: 2px 6px; border-radius: 3px',
      'color: #06b6d4'
    )
    console.log(
      `%c🎯 ${this.t('label.matchedISRs')}`,
      'color: #06b6d4; font-weight: bold'
    )
    console.log(matchedISRs.join(', '))
    if (this.level >= ConsoleLevel.VERBOSE && info && (info.correlationId || info.resourceIds?.length)) {
      console.table({
        'Correlation ID': info.correlationId || '—',
        'Resource IDs': info.resourceIds?.join(', ') || '—',
        [this.t('label.interruptSource')]: source,
      })
    }
    console.groupEnd()
  }

  /**
   * 回声去重命中（NORMAL 级别）
   */
  onInterruptDeduplicated(channel: 'correlationId' | 'resourceId', key: string): void {
    if (!this.enabled || this.level < ConsoleLevel.NORMAL) return

    console.log(
      `%c[${this.t('interrupt.deduplicated')}] %c${this.formatTime()} %c[${channel}] ${key}`,
      'color: #f59e0b; font-weight: bold',
      'color: #666; font-size: 11px',
      'color: #f59e0b; background: #f59e0b15; padding: 2px 6px; border-radius: 3px'
    )
  }

  // ==================== 辅助方法 ====================

  /**
   * 打印流水线阶段
   */
  private printPipelineStages(instruction: QueuedInstruction): void {
    const timestamps = instruction.timestamps

    console.log(`%c${this.t('label.pipelineStages')}`, 'color: #666; font-weight: bold')

    // 打印各阶段之间的耗时
    const transitions = []

    if (timestamps.IF && timestamps.SCH) {
      transitions.push({ label: 'IF→SCH', duration: timestamps.SCH - timestamps.IF })
    }
    if (timestamps.SCH && timestamps.EX) {
      transitions.push({ label: 'SCH→EX', duration: timestamps.EX - timestamps.SCH })
    }
    if (timestamps.EX && timestamps.WB) {
      transitions.push({ label: 'EX→WB', duration: timestamps.WB - timestamps.EX })
    }

    for (const transition of transitions) {
      const bar = this.createDurationBar(transition.duration)
      console.log(
        `  %c${transition.label}%c ${bar} %c${transition.duration}ms`,
        'color: #3b82f6; font-weight: bold',
        'color: #666',
        'color: #666; font-weight: bold'
      )
    }

    // 打印总耗时
    if (timestamps.IF && timestamps.WB) {
      const total = timestamps.WB - timestamps.IF
      console.log(
        `  %c${this.t('label.totalDuration')} %c${total}ms`,
        'color: #666; font-weight: bold',
        'color: #10b981; font-weight: bold; font-size: 14px'
      )
    }

    // 特殊标记
    if (instruction.optimisticSnapshot) {
      console.log(`  %c✓ ${this.t('label.optimisticUpdate')}`, 'color: #8b5cf6')
    }
  }

  /**
   * 打印指令详情
   */
  private printInstructionDetails(instruction: QueuedInstruction): void {
    console.log(`%c${this.t('label.details')}`, 'color: #666; font-weight: bold')
    console.table({
      'Instruction ID': instruction.id,
      'Correlation ID': instruction.context.correlationId,
      Type: instruction.type,
      Status: instruction.status,
      'Created At': instruction.timestamps.IF
        ? new Date(instruction.timestamps.IF).toISOString()
        : 'N/A',
    })

    if (this.level >= ConsoleLevel.DEBUG) {
      console.log(`%c${this.t('label.payload')}`, 'color: #666; font-weight: bold', instruction.payload)

      if (instruction.result) {
        console.log(`%c${this.t('label.backendResult')}`, 'color: #666; font-weight: bold', instruction.result)
      }
    }
  }

  /**
   * 打印智能建议
   */
  private printSuggestions(instruction: QueuedInstruction, error: Error): void {
    const suggestions: string[] = []

    // 根据错误类型给出建议
    if (error.message.includes('database is locked')) {
      suggestions.push(this.t('suggest.dbLocked'))
    }

    if (error.message.includes('Network')) {
      suggestions.push(this.t('suggest.network'))
    }

    if (error.message.includes('timeout')) {
      suggestions.push(this.t('suggest.timeout'))
    }

    // 根据指令类型给出建议
    const duration =
      instruction.timestamps.WB && instruction.timestamps.IF
        ? instruction.timestamps.WB - instruction.timestamps.IF
        : 0

    if (duration > 1000) {
      suggestions.push(this.t('suggest.slowInstruction', { duration }))
    }

    if (suggestions.length > 0) {
      console.log(`%c💡 ${this.t('label.suggestions')}`, 'color: #f59e0b; font-weight: bold')
      suggestions.forEach((s) => {
        console.log(`  • ${s}`)
      })
    }
  }

  /**
   * 创建耗时条形图
   */
  private createDurationBar(duration: number): string {
    const maxWidth = 20
    const width = Math.min(Math.round(duration / 50), maxWidth)
    const bar = '█'.repeat(width)

    return bar
  }

  /**
   * 格式化时间
   */
  private formatTime(): string {
    const now = new Date()
    const timeLocale =
      this.locale === 'zh-CN'
        ? 'zh-CN'
        : this.locale === 'en'
          ? 'en-GB'
          : typeof navigator !== 'undefined' && (navigator.language || '').toLowerCase().startsWith('zh')
            ? 'zh-CN'
            : 'en-GB'
    return now.toLocaleTimeString(timeLocale, {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3,
    } as any)
  }

  /**
   * 判断是否应该打印
   */
  private shouldPrint(instructionType: string): boolean {
    if (!this.enabled) return false
    if (this.level === ConsoleLevel.SILENT) return false
    if (this.filter.size > 0 && !this.filter.has(instructionType)) return false
    return true
  }

  // ==================== 便捷方法 ====================

  /**
   * 打印分隔线
   */
  printSeparator(title?: string): void {
    if (!this.enabled) return

    if (title) {
      console.log(
        `%c━━━━━━━━━━━━━━━━━━━━━━━━━━ ${title} ━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        'color: #666; font-weight: bold'
      )
    } else {
      console.log('%c━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'color: #666')
    }
  }

  /**
   * 打印统计信息
   */
  printStats(stats: { total: number; success: number; failed: number; avgLatency: number }): void {
    if (!this.enabled) return

    console.group(`%c📊 ${this.t('label.stats')}`, 'color: #3b82f6; font-weight: bold; font-size: 14px')

    console.log(`  ${this.t('stats.total')} %c${stats.total}`, 'color: #3b82f6; font-weight: bold')

    console.log(
      `  ${this.t('stats.success')} %c${stats.success} %c(${((stats.success / stats.total) * 100).toFixed(1)}%)`,
      'color: #10b981; font-weight: bold',
      'color: #666'
    )

    console.log(
      `  ${this.t('stats.failed')} %c${stats.failed} %c(${((stats.failed / stats.total) * 100).toFixed(1)}%)`,
      'color: #ef4444; font-weight: bold',
      'color: #666'
    )

    console.log(
      `  ${this.t('stats.avgLatency')} %c${stats.avgLatency.toFixed(0)}ms`,
      'color: #666; font-weight: bold'
    )

    console.groupEnd()
  }
}

// 导出全局单例
export const cpuConsole = new CPUConsole()

// 导出枚举
export { ConsoleLevel }
