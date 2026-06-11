/**
 * EchoSuppressor —— 回声抑制器（可选去重工具类）
 *
 * 给 ISR 用的本机操作表。去重不是控制器的职责，而是 ISR 内项目特定的业务逻辑；
 * 本类只是库提供的现成实现，ISR 可用可不用。
 *
 * 用法：ISR 在 onCompletion 里 remember(notice)，在 onInterrupt 里用 isEcho(event)
 * 判断外部事件是不是本机刚完成操作的回声，是则跳过处理。
 *
 * 两条通道：
 * - correlationId 通道：精确匹配，命中即消费（一次操作对应一条回声事件）；
 * - resourceId 通道：TTL 窗口内任一资源命中即抑制，不消费（一次写操作可能触发多条相关事件）。
 */

export interface EchoSuppressorOptions {
  /** 条目存活时间 ms，默认 30_000 */
  ttlMs?: number
  /** 时钟注入（测试用），默认 () => Date.now() */
  now?: () => number
  /**
   * 命中回调（可用于接 INTERRUPT_DEDUPLICATED 日志事件）。
   * channel 标明命中通道，key 为命中的 correlationId 或 resourceId。
   */
  onSuppressed?: (channel: 'correlationId' | 'resourceId', key: string) => void
}

const DEFAULT_TTL_MS = 30_000

export class EchoSuppressor {
  /** correlationId → 过期时刻 */
  private correlationEntries = new Map<string, number>()
  /** resourceId → 过期时刻 */
  private resourceEntries = new Map<string, number>()

  private readonly ttlMs: number
  private readonly now: () => number
  private readonly onSuppressed?: (channel: 'correlationId' | 'resourceId', key: string) => void

  constructor(options: EchoSuppressorOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
    this.now = options.now ?? (() => Date.now())
    this.onSuppressed = options.onSuppressed
  }

  /**
   * 记录一条本机已完成操作。
   * correlationId 进精确通道；resourceIds 逐个进资源通道；各带 TTL 过期时间。
   */
  remember(notice: { correlationId?: string; resourceIds?: string[] }): void {
    const expiresAt = this.now() + this.ttlMs
    if (notice.correlationId) {
      this.correlationEntries.set(notice.correlationId, expiresAt)
    }
    for (const resourceId of notice.resourceIds ?? []) {
      this.resourceEntries.set(resourceId, expiresAt)
    }
    this.evictExpired()
  }

  /**
   * 判断外部事件是否为本机操作的回声：
   * 1. correlationId 通道精确命中 → true，并消费该条目（命中一次即作废）；
   * 2. resourceId 通道任一命中且未过期 → true，不消费（靠 TTL 自然过期）；
   * 3. 都未命中 → false。
   */
  isEcho(event: { correlationId?: string; resourceIds?: string[] }): boolean {
    const now = this.now()

    if (event.correlationId) {
      const expiresAt = this.correlationEntries.get(event.correlationId)
      if (expiresAt !== undefined) {
        this.correlationEntries.delete(event.correlationId)
        if (expiresAt > now) {
          this.onSuppressed?.('correlationId', event.correlationId)
          return true
        }
      }
    }

    for (const resourceId of event.resourceIds ?? []) {
      const expiresAt = this.resourceEntries.get(resourceId)
      if (expiresAt !== undefined) {
        if (expiresAt > now) {
          this.onSuppressed?.('resourceId', resourceId)
          return true
        }
        this.resourceEntries.delete(resourceId)
      }
    }

    return false
  }

  /** 当前存活条目数（测试/调试用） */
  size(): number {
    this.evictExpired()
    return this.correlationEntries.size + this.resourceEntries.size
  }

  /** 清空两个通道 */
  clear(): void {
    this.correlationEntries.clear()
    this.resourceEntries.clear()
  }

  /** 惰性清扫过期条目（无定时器，避免库持有 timer 影响进程退出/测试） */
  private evictExpired(): void {
    const now = this.now()
    for (const [key, expiresAt] of this.correlationEntries) {
      if (expiresAt <= now) this.correlationEntries.delete(key)
    }
    for (const [key, expiresAt] of this.resourceEntries) {
      if (expiresAt <= now) this.resourceEntries.delete(key)
    }
  }
}
