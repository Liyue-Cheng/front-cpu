import { describe, it, expect } from 'vitest'
import { captureCallSourceFromStack } from '../../src/logging/stack-parser'

describe('stack-parser', () => {
  it('should prefer user src frame over Vite prebundled deps chunk', () => {
    const stack = [
      'Error',
      '    at captureCallSource (http://localhost:5173/node_modules/.vite/deps/chunk-KJV7MQXN.js:10:5)',
      '    at new Promise (<anonymous>)',
      '    at Pipeline.dispatch (http://localhost:5173/node_modules/.vite/deps/chunk-KJV7MQXN.js:846:10)',
      '    at onClick (http://localhost:5173/src/components/Foo.vue:42:13?t=1760628451326)',
    ].join('\n')

    const cs = captureCallSourceFromStack(stack, 1)
    expect(cs).toBeTruthy()
    expect(cs!.file).toContain('src/components/Foo.vue')
    expect(cs!.line).toBe(42)
  })

  it('should fall back to deps chunk when no user frame exists', () => {
    const stack = [
      'Error',
      '    at captureCallSource (http://localhost:5173/node_modules/.vite/deps/chunk-KJV7MQXN.js:10:5)',
      '    at new Promise (<anonymous>)',
      '    at Pipeline.dispatch (http://localhost:5173/node_modules/.vite/deps/chunk-KJV7MQXN.js:846:10)',
    ].join('\n')

    const cs = captureCallSourceFromStack(stack, 1)
    expect(cs).toBeTruthy()
    expect(cs!.file).toContain('node_modules/.vite/deps/')
  })

  it('should handle @fs paths (Vite) and normalize windows separators', () => {
    const stack = [
      'Error',
      '    at captureCallSource (http://localhost:5173/node_modules/.vite/deps/chunk-KJV7MQXN.js:10:5)',
      '    at new Promise (<anonymous>)',
      '    at Pipeline.dispatch (http://localhost:5173/node_modules/.vite/deps/chunk-KJV7MQXN.js:846:10)',
      '    at doDispatch (http://localhost:5173/@fs/E:/projects/demo/src/main.ts:12:3?t=1760628451326)',
    ].join('\n')

    const cs = captureCallSourceFromStack(stack, 1)
    expect(cs).toBeTruthy()
    expect(cs!.file).toContain('projects/demo/src/main.ts')
    expect(cs!.line).toBe(12)
  })
})

