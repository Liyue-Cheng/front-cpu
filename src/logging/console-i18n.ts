export type CPUConsoleLocale = 'en' | 'zh-CN'

export type CPUConsoleI18nKey =
  | 'instruction.created'
  | 'instruction.success'
  | 'instruction.cancelled'
  | 'instruction.failed'
  | 'optimistic.applied'
  | 'optimistic.rolledBack'
  | 'scheduler.conflictWait'
  | 'network.request'
  | 'network.response'
  | 'label.instructionInfo'
  | 'label.payload'
  | 'label.payloadDebugOnly'
  | 'label.callSourceDetails'
  | 'label.backendResult'
  | 'label.wbExecution'
  | 'label.rollbackReason'
  | 'label.pipelineStages'
  | 'label.details'
  | 'label.suggestions'
  | 'label.stats'
  | 'label.reason'
  | 'label.cancelStage'
  | 'label.totalDuration'
  | 'label.optimisticUpdate'
  | 'label.snapshotSaved'
  | 'stats.total'
  | 'stats.success'
  | 'stats.failed'
  | 'stats.avgLatency'
  | 'wb.commitOk'
  | 'wb.commitFail'
  | 'wb.commitArgs'
  | 'wb.commitError'
  | 'wb.commitUnknown'
  | 'wb.noCommit'
  | 'wb.rollbackExecuted'
  | 'wb.rollbackSnapshot'
  | 'wb.rollbackError'
  | 'wb.interruptRegistered'
  | 'interrupt.registered'
  | 'interrupt.dispatched'
  | 'interrupt.spurious'
  | 'interrupt.deduplicated'
  | 'label.isrName'
  | 'label.eventPatterns'
  | 'label.instructionPatterns'
  | 'label.matchedISRs'
  | 'label.interruptSource'
  | 'label.dedupChannel'
  | 'label.dedupKey'
  | 'interrupt.spuriousHint'
  | 'common.unknownReason'
  | 'suggest.dbLocked'
  | 'suggest.network'
  | 'suggest.timeout'
  | 'suggest.slowInstruction'

export type CPUConsoleTranslate = (key: CPUConsoleI18nKey, params?: Record<string, any>) => string

type Dict = Record<CPUConsoleI18nKey, string>

const EN: Dict = {
  'instruction.created': 'Instruction Created',
  'instruction.success': 'Instruction Success',
  'instruction.cancelled': 'Instruction Cancelled',
  'instruction.failed': 'Instruction Failed',
  'optimistic.applied': 'Optimistic Update',
  'optimistic.rolledBack': 'Optimistic Rollback',
  'scheduler.conflictWait': 'Resource conflict, waiting {waitTime}ms',
  'network.request': 'HTTP Request',
  'network.response': 'HTTP Response',
  'label.instructionInfo': 'Instruction Info:',
  'label.payload': 'Payload:',
  'label.payloadDebugOnly': 'Payload: (use level=DEBUG to see payload)',
  'label.callSourceDetails': 'Call Source Details:',
  'label.backendResult': 'Backend Result:',
  'label.wbExecution': 'WB Execution:',
  'label.rollbackReason': 'Rollback Reason:',
  'label.pipelineStages': 'Pipeline Stages:',
  'label.details': 'Details:',
  'label.suggestions': 'Suggestions:',
  'label.stats': 'Pipeline Stats',
  'label.reason': 'Reason:',
  'label.cancelStage': 'Cancelled At:',
  'label.totalDuration': 'Total:',
  'label.optimisticUpdate': 'Optimistic Update',
  'label.snapshotSaved': 'snapshot saved (for rollback)',
  'stats.total': 'Total:',
  'stats.success': 'Success:',
  'stats.failed': 'Failed:',
  'stats.avgLatency': 'Avg latency:',
  'wb.commitOk': '✅ commit() succeeded',
  'wb.commitFail': '❌ commit() failed',
  'wb.commitArgs': '📝 commit args:',
  'wb.commitError': '🚨 commit error:',
  'wb.commitUnknown': '⚠️ commit() status unknown',
  'wb.noCommit': '⏭️ no commit()',
  'wb.rollbackExecuted': '🔄 optimistic rollback executed',
  'wb.rollbackSnapshot': '📋 rollback snapshot:',
  'wb.rollbackError': '🚨 rollback error:',
  'wb.interruptRegistered': '🎯 registered to interrupt handler (SSE dedup)',
  'interrupt.registered': 'ISR Registered',
  'interrupt.dispatched': 'Interrupt Received',
  'interrupt.spurious': 'Spurious Interrupt',
  'interrupt.deduplicated': 'Echo Suppressed',
  'label.isrName': 'ISR Name:',
  'label.eventPatterns': 'Event Patterns:',
  'label.instructionPatterns': 'Instruction Patterns:',
  'label.matchedISRs': 'Matched ISRs:',
  'label.interruptSource': 'Source:',
  'label.dedupChannel': 'Channel:',
  'label.dedupKey': 'Key:',
  'interrupt.spuriousHint': 'No ISR matches this interrupt type — check event patterns.',
  'common.unknownReason': 'Unknown',
  'suggest.dbLocked': 'Backend database is locked; check write lock/transaction handling.',
  'suggest.network': 'Network error; check whether backend service is running.',
  'suggest.timeout': 'Request timeout; consider increasing timeout or optimizing backend.',
  'suggest.slowInstruction': 'Execution took {duration}ms (> 1000ms); investigate performance.',
}

const ZH_CN: Dict = {
  'instruction.created': '指令创建',
  'instruction.success': '指令成功',
  'instruction.cancelled': '指令取消',
  'instruction.failed': '指令失败',
  'optimistic.applied': '乐观更新',
  'optimistic.rolledBack': '乐观回滚',
  'scheduler.conflictWait': '资源冲突，等待 {waitTime}ms',
  'network.request': '网络请求',
  'network.response': '网络响应',
  'label.instructionInfo': '指令信息:',
  'label.payload': '指令参数 (Payload):',
  'label.payloadDebugOnly': '指令参数: (use level=DEBUG to see payload)',
  'label.callSourceDetails': '调用源详情:',
  'label.backendResult': '后端返回 (Result):',
  'label.wbExecution': 'WB阶段执行记录:',
  'label.rollbackReason': '回滚原因:',
  'label.pipelineStages': '流水线阶段:',
  'label.details': '详细信息:',
  'label.suggestions': '建议:',
  'label.stats': '流水线统计',
  'label.reason': '原因:',
  'label.cancelStage': '取消阶段:',
  'label.totalDuration': '总耗时:',
  'label.optimisticUpdate': '乐观更新',
  'label.snapshotSaved': '已保存快照（用于回滚）',
  'stats.total': '总指令数:',
  'stats.success': '成功:',
  'stats.failed': '失败:',
  'stats.avgLatency': '平均延迟:',
  'wb.commitOk': '✅ commit() 函数执行成功',
  'wb.commitFail': '❌ commit() 函数执行失败',
  'wb.commitArgs': '📝 commit 调用参数:',
  'wb.commitError': '🚨 commit 错误:',
  'wb.commitUnknown': '⚠️  commit() 状态未知',
  'wb.noCommit': '⏭️  无 commit() 函数',
  'wb.rollbackExecuted': '🔄 执行了乐观更新回滚',
  'wb.rollbackSnapshot': '📋 回滚快照:',
  'wb.rollbackError': '🚨 回滚错误:',
  'wb.interruptRegistered': '🎯 已注册到中断处理器 (SSE去重)',
  'interrupt.registered': 'ISR 注册',
  'interrupt.dispatched': '收到中断',
  'interrupt.spurious': '伪中断',
  'interrupt.deduplicated': '回声去重',
  'label.isrName': 'ISR 名称:',
  'label.eventPatterns': '事件模式:',
  'label.instructionPatterns': '指令模式:',
  'label.matchedISRs': '命中的 ISR:',
  'label.interruptSource': '事件源:',
  'label.dedupChannel': '去重通道:',
  'label.dedupKey': '命中键:',
  'interrupt.spuriousHint': '没有任何 ISR 匹配此中断类型——检查事件模式注册',
  'common.unknownReason': '未知原因',
  'suggest.dbLocked': '后端数据库锁定，检查写入许可/事务锁是否正确获取',
  'suggest.network': '网络错误，检查后端服务是否运行',
  'suggest.timeout': '请求超时，考虑增加超时时间或优化后端性能',
  'suggest.slowInstruction': '执行耗时 {duration}ms，超过 1 秒，检查是否存在性能问题',
}

function format(template: string, params: Record<string, any> | undefined): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(params[key] ?? `{${key}}`))
}

export function createCPUConsoleTranslator(locale: CPUConsoleLocale): CPUConsoleTranslate {
  const dict = locale === 'zh-CN' ? ZH_CN : EN
  return (key, params) => format(dict[key], params)
}


