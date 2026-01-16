/**
 * 可取消的 Promise 包装器
 * 
 * 将任意 Promise 与 AbortSignal 结合，使其可以被外部取消
 */

/**
 * 将 AbortSignal 转换为 Promise
 * 当 abort 事件触发时，Promise 会 reject
 */
function abortSignalToPromise(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    // 如果已经被 abort，立即 reject
    if (signal.aborted) {
      reject(new Error('Operation was aborted'))
      return
    }

    // 监听 abort 事件
    const abortHandler = () => {
      reject(new Error('Operation was aborted'))
    }
    
    signal.addEventListener('abort', abortHandler, { once: true })
  })
}

/**
 * 将 Promise 包装为可取消的版本
 * 
 * @param promise 原始 Promise
 * @param abortSignal 取消信号
 * @returns 可取消的 Promise
 * 
 * 工作原理：
 * - 使用 Promise.race 让 promise 和 abortPromise 竞争
 * - 如果 abort 先触发，整个操作会立即被 reject
 * - 如果 promise 先完成，正常返回结果
 * 
 * 效果：
 * - 对 fetch：网络请求会被立即取消
 * - 对自定义 execute：即使不处理 signal，也会被中断
 */
export function makeAbortable<T>(
  promise: Promise<T>,
  abortSignal?: AbortSignal
): Promise<T> {
  // 如果没有提供 signal，直接返回原 promise
  if (!abortSignal) {
    return promise
  }

  // 如果 signal 已经 aborted，立即 reject
  if (abortSignal.aborted) {
    return Promise.reject(new Error('Operation was aborted'))
  }

  // 使用 Promise.race 让执行和取消竞争
  return Promise.race([
    promise,
    abortSignalToPromise(abortSignal)
  ])
}

/**
 * 创建一个可取消的延迟函数
 * 
 * @param ms 延迟毫秒数
 * @param abortSignal 取消信号
 */
export function cancellableDelay(ms: number, abortSignal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (abortSignal?.aborted) {
      reject(new Error('Operation was aborted'))
      return
    }

    const timeoutId = setTimeout(() => {
      resolve()
    }, ms)

    abortSignal?.addEventListener('abort', () => {
      clearTimeout(timeoutId)
      reject(new Error('Operation was aborted'))
    }, { once: true })
  })
}


