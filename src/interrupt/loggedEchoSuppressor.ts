/**
 * createLoggedEchoSuppressor —— 接好日志的 EchoSuppressor 工厂
 *
 * EchoSuppressor 本体零依赖（不 import logging）；想让去重命中出现在
 * CPU 日志（INTERRUPT_DEDUPLICATED）里，用这个工厂创建即可。
 */

import { cpuEventCollector, cpuConsole } from '../logging/runtime'
import { EchoSuppressor } from './EchoSuppressor'
import type { EchoSuppressorOptions } from './EchoSuppressor'

export function createLoggedEchoSuppressor(
  options: Omit<EchoSuppressorOptions, 'onSuppressed'> = {}
): EchoSuppressor {
  return new EchoSuppressor({
    ...options,
    onSuppressed: (channel, key) => {
      cpuEventCollector.onInterruptDeduplicated?.(channel, key)
      cpuConsole.onInterruptDeduplicated?.(channel, key)
    },
  })
}
