/**
 * 模式匹配工具
 *
 * 语义与 ResourceStrategyRegistry.matchPattern 保持一致：
 * - '*'        匹配全部
 * - 'task:*'   后缀通配，前缀匹配
 * - 'task:123' 精确匹配
 */

export function matchesPattern(value: string, pattern: string): boolean {
  if (pattern === '*') {
    return true
  }
  if (pattern.endsWith('*')) {
    const prefix = pattern.slice(0, -1)
    return value.startsWith(prefix)
  }
  return value === pattern
}

/**
 * 判断 value 是否匹配任一模式
 */
export function matchesAnyPattern(value: string, patterns: string[]): boolean {
  return patterns.some((pattern) => matchesPattern(value, pattern))
}
