/**
 * 资源调度策略模块
 */

export type { SchedulingStrategy, ResourceStrategyConfig, StrategyContext } from './types'
export {
  resourceStrategyRegistry,
  registerResourceStrategy,
  registerResourceStrategies,
  setDefaultSchedulingStrategy,
} from './ResourceStrategyRegistry'


