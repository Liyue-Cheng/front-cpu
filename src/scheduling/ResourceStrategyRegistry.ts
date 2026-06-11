/**
 * 资源调度策略注册表
 * 
 * 用于配置不同资源的调度策略
 */

import type { SchedulingStrategy, ResourceStrategyConfig } from './types'

export class ResourceStrategyRegistry {
  private strategies: ResourceStrategyConfig[] = []
  /**
   * 默认策略：out-of-order（乱序并发），与 README 一致。
   * v0.2.0 行为变更：此前代码默认 serial 与文档不符；
   * 依赖隐式 serial 的项目请显式调用 setDefaultSchedulingStrategy('serial')。
   */
  private defaultStrategy: SchedulingStrategy = 'out-of-order'

  /**
   * 注册资源策略
   */
  register(config: ResourceStrategyConfig): void {
    // 检查是否已存在相同的 pattern
    const existingIndex = this.strategies.findIndex(s => s.pattern === config.pattern)
    if (existingIndex !== -1) {
      // 替换已存在的配置
      this.strategies[existingIndex] = config
    } else {
      // 添加新配置
      this.strategies.push(config)
    }
  }

  /**
   * 批量注册策略
   */
  registerBatch(configs: ResourceStrategyConfig[]): void {
    configs.forEach(config => this.register(config))
  }

  /**
   * 设置默认策略
   */
  setDefaultStrategy(strategy: SchedulingStrategy): void {
    this.defaultStrategy = strategy
  }

  /**
   * 获取资源的调度策略
   * 
   * 优先级：
   * 1. 指令级别配置（来自 InstructionMeta）
   * 2. 资源级别配置（来自 ResourceStrategyRegistry）
   * 3. 全局默认策略
   */
  getStrategy(resourceId: string, instructionStrategy?: SchedulingStrategy): SchedulingStrategy {
    // 1. 如果指令明确指定了策略，优先使用
    if (instructionStrategy) {
      return instructionStrategy
    }

    // 2. 查找匹配的资源策略
    for (const config of this.strategies) {
      if (this.matchPattern(resourceId, config.pattern)) {
        return config.strategy
      }
    }

    // 3. 使用默认策略
    return this.defaultStrategy
  }

  /**
   * 匹配资源 ID 是否符合模式
   * 支持简单的通配符：
   * - "task:*" 匹配所有以 "task:" 开头的资源
   * - "task:123" 精确匹配
   */
  private matchPattern(resourceId: string, pattern: string): boolean {
    if (pattern === '*') {
      return true
    }

    if (pattern.endsWith('*')) {
      const prefix = pattern.slice(0, -1)
      return resourceId.startsWith(prefix)
    }

    return resourceId === pattern
  }

  /**
   * 获取所有已注册的策略（用于调试）
   */
  getAllStrategies(): ResourceStrategyConfig[] {
    return [...this.strategies]
  }

  /**
   * 清空所有策略
   */
  clear(): void {
    this.strategies = []
  }
}

// 导出单例
export const resourceStrategyRegistry = new ResourceStrategyRegistry()

/**
 * 便捷函数：注册资源策略
 */
export function registerResourceStrategy(config: ResourceStrategyConfig): void {
  resourceStrategyRegistry.register(config)
}

/**
 * 便捷函数：批量注册资源策略
 */
export function registerResourceStrategies(configs: ResourceStrategyConfig[]): void {
  resourceStrategyRegistry.registerBatch(configs)
}

/**
 * 便捷函数：设置默认策略
 */
export function setDefaultSchedulingStrategy(strategy: SchedulingStrategy): void {
  resourceStrategyRegistry.setDefaultStrategy(strategy)
}

