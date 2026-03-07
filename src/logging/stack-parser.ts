/**
 * 调用栈解析工具
 *
 * 用于从 Error.stack 中提取调用源信息（文件路径、行号、列号）
 */

import type { CallSource } from './types'

/**
 * 捕获并解析调用栈，获取调用源信息
 *
 * @param skipFrames 跳过的栈帧数（用于跳过内部函数）
 * @returns 调用源信息，解析失败返回 undefined
 */
export function captureCallSource(skipFrames: number = 0): CallSource | undefined {
  try {
    const error = new Error()
    const stack = error.stack

    if (!stack) {
      return undefined
    }

    return captureCallSourceFromStack(stack, skipFrames)
  } catch (error) {
    console.warn('Failed to capture call source:', error)
    return undefined
  }
}

/**
 * 从给定 stack 字符串中解析调用源（可测试）
 *
 * 说明：
 * - 浏览器环境的 Error.stack 通常不会应用 sourcemap 映射
 * - 在 Vite dev 中，依赖会被预打包到 node_modules/.vite/deps/chunk-*.js
 * - 因此这里不能“遇到第一个可解析帧就返回”，而是要优先选择用户业务代码（例如 src/）
 */
export function captureCallSourceFromStack(
  stack: string,
  skipFrames: number = 0
): CallSource | undefined {
  try {
    const lines = stack.split('\n')

    // 跳过第一行（Error message）和 captureCallSource 本身
    // 从第 2 行开始（索引 2），再加上额外跳过的帧数
    const startIndex = 2 + skipFrames

    const candidates: CallSource[] = []

    for (let i = startIndex; i < lines.length; i++) {
      const line = lines[i]
      if (!line) continue

      // 跳过不包含有用信息的行
      if (line.includes('<anonymous>') || line.includes('new Promise')) {
        continue
      }

      const parsed = parseStackLine(line)
      if (!parsed) continue
      candidates.push(parsed)
    }

    return pickBestCallSource(candidates)
  } catch (error) {
    console.warn('Failed to capture call source from stack:', error)
    return undefined
  }
}

/**
 * 解析单行调用栈
 */
function parseStackLine(line: string): CallSource | undefined {
  try {
    const trimmed = line.trim()
    if (!trimmed) return undefined

    // Chrome/V8: at func (path:line:column) / at path:line:column
    if (trimmed.startsWith('at ')) {
      const withoutAt = trimmed.slice(3).trim()
      const inParens = withoutAt.match(/^(.*?)\s+\((.*)\)$/)

      const functionName = inParens?.[1]?.trim() || undefined
      const location = inParens?.[2] || withoutAt
      const parsedLocation = parseLocationWithRightScan(location)
      if (!parsedLocation) return undefined

      return {
        file: cleanFilePath(parsedLocation.filePath),
        line: parsedLocation.line,
        column: parsedLocation.column,
        function: functionName,
        raw: trimmed,
      }
    }

    // Firefox: functionName@path:line:column
    const atIndex = trimmed.lastIndexOf('@')
    if (atIndex > 0) {
      const functionName = trimmed.slice(0, atIndex).trim() || undefined
      const location = trimmed.slice(atIndex + 1).trim()
      const parsedLocation = parseLocationWithRightScan(location)
      if (!parsedLocation) return undefined

      return {
        file: cleanFilePath(parsedLocation.filePath),
        line: parsedLocation.line,
        column: parsedLocation.column,
        function: functionName,
        raw: trimmed,
      }
    }

    return undefined
  } catch (error) {
    console.warn('Failed to parse stack line:', line, error)
    return undefined
  }
}

function parseLocationWithRightScan(
  rawLocation: string
): { filePath: string; line: number; column: number } | undefined {
  const noTrailingParen = rawLocation.replace(/\)+$/, '')
  const noQuery = (noTrailingParen.split('?')[0] || noTrailingParen).trim()
  if (!noQuery) return undefined

  const lastColon = noQuery.lastIndexOf(':')
  if (lastColon < 0) return undefined

  const columnStr = noQuery.slice(lastColon + 1)
  if (!/^\d+$/.test(columnStr)) return undefined

  const beforeColumn = noQuery.slice(0, lastColon)
  const secondColon = beforeColumn.lastIndexOf(':')
  if (secondColon < 0) return undefined

  const lineStr = beforeColumn.slice(secondColon + 1)
  if (!/^\d+$/.test(lineStr)) return undefined

  const filePath = beforeColumn.slice(0, secondColon)
  if (!filePath) return undefined

  return {
    filePath,
    line: parseInt(lineStr, 10),
    column: parseInt(columnStr, 10),
  }
}

function pickBestCallSource(candidates: CallSource[]): CallSource | undefined {
  if (candidates.length === 0) return undefined

  // 分层筛选：优先用户业务代码，其次非 Vite 预打包依赖，最后兜底返回任意可解析帧
  const tiers: Array<(c: CallSource) => boolean> = [
    (c) => !isInternalCPUFrame(c) && !isViteDepsFrame(c) && !isNodeModulesFrame(c),
    (c) => !isInternalCPUFrame(c) && !isViteDepsFrame(c),
    (c) => true,
  ]

  for (const inTier of tiers) {
    const filtered = candidates.filter(inTier)
    if (filtered.length > 0) {
      // 先按“更像业务代码”排序，再用栈顺序（越靠前越接近调用点）做 tie-breaker
      return filtered
        .map((c, idx) => ({ c, idx, score: scoreCallSource(c) }))
        .sort((a, b) => a.score - b.score || a.idx - b.idx)[0]!.c
    }
  }

  return candidates[0]
}

function scoreCallSource(c: CallSource): number {
  const file = normalizePath(c.file)

  // 越小越优先
  if (isAppSourceFrame(c)) return 0
  if (isViteDepsFrame(c)) return 100
  if (isNodeModulesFrame(c)) return 80
  if (file.includes('/dist/')) return 60
  return 20
}

function normalizePath(p: string): string {
  return (p || '').replace(/\\/g, '/')
}

function isAppSourceFrame(c: CallSource): boolean {
  const file = normalizePath(c.file)
  // 说明：调用方不一定是 Vue，这里覆盖常见的 TS/JS 入口与框架目录
  if (/(^|\/)(src|app|pages|components)\//.test(file)) return true
  if (/\.(vue|ts|tsx|js|jsx|mjs|cjs)$/.test(file)) return true
  return false
}

function isViteDepsFrame(c: CallSource): boolean {
  const file = normalizePath(c.file)
  return file.includes('/.vite/deps/') || file.includes('.vite/deps/')
}

function isNodeModulesFrame(c: CallSource): boolean {
  const file = normalizePath(c.file)
  return file.includes('/node_modules/') || file.startsWith('node_modules/')
}

function isInternalCPUFrame(c: CallSource): boolean {
  const file = normalizePath(c.file)

  // 兼容：源码直引（路径里会出现 /cpu/...）
  if (file.includes('/cpu/Pipeline.ts') || file.includes('/cpu/stages/') || file.includes('/cpu/logging/')) {
    return true
  }

  // 兼容：NPM 包（包名为 front-cpu）
  if (file.includes('/node_modules/front-cpu/') || file.startsWith('node_modules/front-cpu/')) {
    return true
  }

  return false
}

/**
 * 清理文件路径
 * - 移除 file:// 协议
 * - 移除 webpack:// 前缀
 * - 移除 Vite 时间戳参数 (?t=...)
 * - 转换为相对于项目根目录的路径
 */
function cleanFilePath(filePath: string): string {
  let cleaned = filePath

  // 统一分隔符（Windows 也使用 / 做匹配）
  cleaned = cleaned.replace(/\\/g, '/')

  // 移除 file:// 协议
  cleaned = cleaned.replace(/^file:\/\/\//, '')

  // 移除 webpack:// 前缀
  cleaned = cleaned.replace(/^webpack:\/\/\//, '')

  // 移除 http:// 或 https://（开发服务器）
  cleaned = cleaned.replace(/^https?:\/\/[^/]+\//, '')

  const hasFsPrefix = cleaned.startsWith('@fs/')

  // Vite: /@fs/ 前缀表示文件系统路径
  cleaned = cleaned.replace(/^@fs\//, '')

  // 🔥 移除 Vite 时间戳参数 (?t=1760628451326)
  cleaned = cleaned.replace(/\?t=\d+/, '')

  // 移除其他查询参数
  const withoutQuery = cleaned.split('?')[0]
  cleaned = withoutQuery || cleaned

  // 保留 node_modules 路径（用于识别依赖来源）
  const nodeModulesIndex = cleaned.indexOf('node_modules/')
  if (nodeModulesIndex >= 0) {
    return cleaned.slice(nodeModulesIndex)
  }

  // @fs 的绝对路径尽量保留完整信息
  if (hasFsPrefix) {
    return cleaned
  }

  // 尝试提取相对路径（从 src/ 或 @/ 开始）
  const srcMatch = cleaned.match(/(src\/.+)/)
  if (srcMatch && srcMatch[1]) {
    return srcMatch[1]
  }

  // 如果包含完整路径，尝试提取文件名和上层目录
  const segments = cleaned.split('/')
  if (segments.length >= 3) {
    // 返回最后3个段（例如：components/parts/TaskCard.vue）
    return segments.slice(-3).join('/')
  }

  return cleaned
}

/**
 * 格式化调用源为可读字符串
 */
export function formatCallSource(callSource: CallSource): string {
  const funcPrefix = callSource.function ? `${callSource.function} @ ` : ''
  return `${funcPrefix}${callSource.file}:${callSource.line}:${callSource.column}`
}

/**
 * 格式化调用源为简短字符串（仅文件和行号）
 */
export function formatCallSourceShort(callSource: CallSource): string {
  return `${callSource.file}:${callSource.line}`
}
