# 🚀 CPU Pipeline

Frontend instruction execution system with out-of-order execution, inspired by modern CPU architecture.

## ✨ Features

- **Out-of-Order Execution**: Instructions can execute in parallel when there are no resource conflicts
- **Resource Conflict Detection**: Automatic management of instruction dependencies
- **Instruction Scheduling**: Maximizes concurrent execution
- **Complete Observability**: Every instruction's execution process is traceable
- **Type Safety**: Full TypeScript support
- **Framework Agnostic**: Works with Vue, React, Svelte, or vanilla JS

## 📦 Installation

```bash
npm install @cutie/cpu-pipeline
# or
pnpm add @cutie/cpu-pipeline
# or
yarn add @cutie/cpu-pipeline
```

## 🎯 Quick Start

### Basic Usage

```typescript
import {
  Pipeline,
  setHttpClient,
  setCorrelationIdGenerator,
  registerISA,
} from '@cutie/cpu-pipeline'

// 1. Set up HTTP client adapter
const httpClient = {
  get: async (url, config) => fetch(url, config).then(r => r.json()),
  post: async (url, data, config) => fetch(url, { method: 'POST', body: JSON.stringify(data), ...config }).then(r => r.json()),
  // ... other methods
}
setHttpClient(httpClient)

// 2. Set up CorrelationId generator
setCorrelationIdGenerator({
  generate: () => `corr-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
})

// 3. Define your ISA (Instruction Set Architecture)
const MyISA = {
  'task.complete': {
    meta: {
      description: 'Complete a task',
      category: 'task',
      resourceIdentifier: (payload) => [`task:${payload.id}`],
      priority: 7,
      timeout: 10000,
    },
    request: {
      method: 'POST',
      url: (payload) => `/tasks/${payload.id}/completion`,
      body: () => ({}),
    },
    commit: async (result, payload, context) => {
      // Update your state/store here
      console.log('Task completed:', result)
    },
  },
}
registerISA(MyISA)

// 4. Create pipeline instance
const pipeline = new Pipeline({
  tickInterval: 16,
  maxConcurrency: 10,
})

// 5. Start and use
pipeline.start()

// Dispatch instructions (returns Promise)
await pipeline.dispatch('task.complete', { id: 'task-123' })

// Multiple instructions run in parallel (if no resource conflicts)
pipeline.dispatch('task.complete', { id: 'task-1' })
pipeline.dispatch('task.complete', { id: 'task-2' })
pipeline.dispatch('task.complete', { id: 'task-3' })
```

### Vue Integration

```typescript
import { ref } from 'vue'
import { Pipeline, type IReactiveState } from '@cutie/cpu-pipeline'

// Create Vue-compatible reactive state factory
function createVueReactiveState<T>(initialValue: T): IReactiveState<T> {
  const state = ref(initialValue)
  const subscribers: Array<(value: T) => void> = []

  watch(state, (newValue) => {
    subscribers.forEach((cb) => cb(newValue as T))
  }, { deep: true })

  return {
    get value() {
      return state.value as T
    },
    setValue(newValue: T) {
      state.value = newValue as any
    },
    subscribe(callback) {
      subscribers.push(callback)
      return () => {
        const index = subscribers.indexOf(callback)
        if (index > -1) subscribers.splice(index, 1)
      }
    },
  }
}

// Use Vue reactive state
const pipeline = new Pipeline({
  reactiveStateFactory: createVueReactiveState,
})
```

## 🏗️ Architecture

```
┌─────────────────────────────────────────┐
│          Component Layer                │
│   dispatch('type', payload)             │
└──────────────┬──────────────────────────┘
               ↓
┌──────────────▼──────────────────────────┐
│  IF (Instruction Fetch)                 │
│  - Generate ID                          │
│  - Start tracking                       │
└──────────────┬──────────────────────────┘
               ↓
┌──────────────▼──────────────────────────┐
│  SCH (Scheduler) ⭐                     │
│  - Check concurrency limit              │
│  - Detect resource conflicts            │
│  - Issue ready instructions             │
└──────────────┬──────────────────────────┘
               ↓
┌──────────────▼──────────────────────────┐
│  EX (Execute)                           │
│  - Validate                             │
│  - Execute HTTP request/logic           │
│  - Handle timeout                       │
└──────────────┬──────────────────────────┘
               ↓
┌──────────────▼──────────────────────────┐
│  RES (Response)                         │
│  - Process result                       │
│  - Handle errors                        │
└──────────────┬──────────────────────────┘
               ↓
┌──────────────▼──────────────────────────┐
│  WB (Write Back)                        │
│  - Commit result                        │
│  - Release resources                    │
│  - Complete tracking                    │
└─────────────────────────────────────────┘
```

## 🎮 Development

### Run Playground

```bash
pnpm install
pnpm dev
```

Open http://localhost:3000 to see the interactive playground.

### Run Tests

```bash
pnpm test
```

### Run Benchmarks

```bash
pnpm bench
```

## 📖 Documentation

- [API Documentation](./docs/API.md)
- [Architecture Guide](./docs/ARCHITECTURE.md)
- [ISA Development Guide](./docs/ISA_GUIDE.md)

## 🤝 Contributing

Contributions are welcome! Please read our contributing guidelines first.

## 📄 License

MIT

## 🙏 Acknowledgements

Inspired by modern CPU pipeline architecture and out-of-order execution.

