import { cpuEventCollector, cpuConsole, cpuLogger } from './logging'
import { captureCallSource } from './logging/stack-parser'
import { setLoggingProvider } from './logging/runtime'

setLoggingProvider({
  cpuEventCollector,
  cpuConsole,
  cpuLogger,
  captureCallSource,
})

export * from './index'
export * from './logging'





