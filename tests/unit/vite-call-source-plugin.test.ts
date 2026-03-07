import { describe, expect, it } from 'vitest'
import { injectCallSourceToDispatch } from '../../src/plugins/vite-call-source'

describe('vite call source plugin', () => {
  it('injects callSource for dispatch(type, payload)', () => {
    const code = [
      "import { Pipeline } from 'front-cpu'",
      'const pipeline = new Pipeline()',
      "pipeline.dispatch('task.update', { id: 1 })",
    ].join('\n')

    const transformed = injectCallSourceToDispatch(code, {
      id: '/src/views/TaskList.ts',
      packageNames: ['front-cpu'],
    })

    expect(transformed).toContain('pipeline.dispatch(')
    expect(transformed).toContain('undefined')
    expect(transformed).toContain('callSource:')
    expect(transformed).toContain('src/views/TaskList.ts')
  })

  it('merges with existing options for dispatch(type, payload, source, options)', () => {
    const code = [
      "import { Pipeline } from 'front-cpu'",
      'const cpu = new Pipeline()',
      "cpu.dispatch('task.update', payload, 'user', { tags: ['list'] })",
    ].join('\n')

    const transformed = injectCallSourceToDispatch(code, {
      id: '/src/views/TaskList.ts',
      packageNames: ['front-cpu'],
    })

    expect(transformed).toContain('{ ...({ tags: [\'list\'] }), callSource:')
  })

  it('skips injection when callSource already exists', () => {
    const code = [
      "import { Pipeline } from 'front-cpu'",
      'const cpu = new Pipeline()',
      "cpu.dispatch('task.update', payload, 'user', { callSource: { file: 'x.ts', line: 1, column: 1, raw: 'manual' } })",
    ].join('\n')

    const transformed = injectCallSourceToDispatch(code, {
      id: '/src/views/TaskList.ts',
      packageNames: ['front-cpu'],
    })

    expect(transformed).toBe(code)
  })

  it('does not rewrite unrelated dispatch calls', () => {
    const code = [
      "import { useStore } from 'vuex'",
      'const store = useStore()',
      "store.dispatch('task/update', payload)",
    ].join('\n')

    const transformed = injectCallSourceToDispatch(code, {
      id: '/src/views/TaskList.ts',
      packageNames: ['front-cpu'],
    })

    expect(transformed).toBe(code)
  })

  it('supports front-cpu/debug import path', () => {
    const code = [
      "import { Pipeline } from 'front-cpu/debug'",
      'const pipeline = new Pipeline()',
      "pipeline.dispatch('task.update', payload)",
    ].join('\n')

    const transformed = injectCallSourceToDispatch(code, {
      id: '/src/views/TaskList.ts',
      packageNames: ['front-cpu', 'front-cpu/debug'],
    })

    expect(transformed).toContain('callSource:')
  })
})
