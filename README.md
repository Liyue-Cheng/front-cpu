# FrontCPU

> A declarative execution engine for frontend side effects: **declare resources, get concurrency for free.**
>
> Every side effect is a registered instruction that declares which resources it
> touches. Everything else — parallel vs. queued, cancelling stale requests,
> reader-writer locks, full lifecycle tracing — is derived by a five-stage pipeline.

```typescript
registerISA({
  'task.update': {
    meta: { resourceIdentifier: (p) => [`task:${p.id}`] },  // declare resources
    request: { method: 'PUT', url: (p) => `/api/tasks/${p.id}` },
    commit: async (result) => { store.tasks[result.id] = result },
  },
})

pipeline.dispatch('task.update', { id: 1, data })  // the scheduler takes it from here
```

---

## The Async Nightmare in Frontend

Every frontend developer has been through this:

```javascript
console.log('starting request...')
console.log('did this run?')
console.log('why didnt this run???')
console.log('fuck')
```

**Race conditions** — the user switches tabs quickly, three requests return out of
order, and the UI shows whichever came back first instead of what was clicked last.
**Write reordering** — whether `updateUser(Alice)` or `updateUser(Bob)` reaches the
server first is up to the network's mood.
**Zero observability** — did the request even fire? Where is it stuck? Did the
optimistic update roll back? How do you reproduce this bug?

The ecosystem answers these piecemeal: TanStack Query for read caching, `takeLatest`
for search races, p-queue for serialization, hand-rolled AbortController wiring for
cancellation. One library per problem, one mental model per library.

**FrontCPU's answer: these are all the same problem — data-dependency scheduling.
And CPUs solved it decades ago.**

A modern CPU doesn't execute instructions one by one: it analyzes dependencies,
runs independent operations in parallel, queues conflicting ones, and tracks every
instruction's state. Your frontend should do the same.

---

## Three Core Values

### 1. Declarative concurrency — races aren't avoided by being careful; they're declared away

Each instruction declares which resources it touches via `resourceIdentifier`;
the scheduler derives execution order from that. Four strategies cover everything
(see [Scheduling Strategies](#scheduling-strategies)):

| Strategy | Behavior | Typical use |
|----------|----------|-------------|
| `out-of-order` (default) | concurrent unless conflicting | independent reads/writes |
| `serial` | strict queue per resource | consecutive writes to one entity |
| `latest` | auto-cancel stale instructions | search boxes, autosave |
| `read-write` | shared reads, exclusive writes | read-heavy workloads |

You stop writing debounce/lock/cancel-the-previous-request code — you declare data
dependencies and the engine derives the execution plan.

### 2. The ISA central registry — a structural device for high cohesion, low coupling

Every side effect is a **named instruction** in one registry:

- **High cohesion**: an operation's request config, optimistic update, commit logic
  and scheduling declaration live together in one instruction definition — not
  scattered across components, services, and stores.
- **Low coupling**: the UI only dispatches intent — `dispatch('task.complete', {id})` —
  and imports no service layer. Swap the backend, change retries, add optimistic
  updates: the UI doesn't change a line.
- **Auditable, evolvable**: `grep registerISA` shows every side effect the app can
  perform; a new feature is one new registry entry, so diffs all look alike.
- **The AI-era dividend**: for coding agents, a central registry provides the
  **single correct answer** — no inventing a seventh way to make a request. When a
  codebase is written mostly by AI, strong structural convention is productivity.

### 3. A complete causality loop — outbound instructions + inbound interrupts

Instructions are outbound (app → world); the interrupt system is inbound
(world → app); completion notices stitch them together:

```
local instruction completes ──CompletionNotice──▶ ISR remembers ──▶ external echo ──▶ suppressed
genuine external event ──raise──▶ InterruptController ──▶ ISR syncs state
```

SSE, WebSocket, and file-watcher events all enter through
`pipeline.interrupts.raise()` and get routed to registered interrupt service
routines (ISRs); correlation ids span both directions, so
`cpuLogger.getCorrelationTrace()` can pull out the full causal chain of one
operation. See [Interrupt System](#interrupt-system).

### Bonus: zero-code observability

A byproduct of every side effect passing through one chokepoint — without writing
a single log line you get:

```
[Success] 14:32:15.456 task.update 333ms 📍 src/views/TaskList.vue:42
  ├─ 📝 Payload: { id: 1, data: { name: 'test' } }
  ├─ 📥 Response: { id: 1, name: 'test', updatedAt: '...' }
  ├─ 💾 WB Stage: commit() executed successfully
  └─ Pipeline Stages:
       IF→SCH  0ms
       SCH→EX  2ms
       EX→WB ██████ 331ms
       Total: 333ms
```

Millisecond timestamps, clickable call sources, per-stage timing bars, failures
auto-expanding with smart suggestions, unique instruction and correlation ids.
Five log levels; zero production bundle cost (the debug system lives in a separate
`front-cpu/debug` entry).

---

## Installation & Quick Start

```bash
npm install front-cpu
```

```typescript
import { Pipeline, setHttpClient, registerISA } from 'front-cpu'

// 1. Configure the HTTP client (for declarative `request`; skip if you only use `execute`)
setHttpClient({
  get: (url, config) => fetch(url, config).then(r => r.json()),
  post: (url, data, config) =>
    fetch(url, { method: 'POST', body: JSON.stringify(data), ...config })
      .then(r => r.json()),
})

// 2. Define the instruction set
registerISA({
  'user.fetch': {
    meta: {
      description: 'Fetch user info',
      resourceIdentifier: (p) => [`user:${p.id}`],
    },
    request: { method: 'GET', url: (p) => `/api/users/${p.id}` },
    commit: async (result) => { store.user = result },
  },
})

// 3. Create and start the pipeline
const pipeline = new Pipeline({ maxConcurrency: 10 })
pipeline.start()

// 4. Dispatch
const user = await pipeline.dispatch('user.fetch', { id: 1 })
```

A full instruction definition (optimistic update, custom execute, scheduling):

```typescript
registerISA({
  'task.complete': {
    meta: {
      description: 'Complete a task',
      category: 'task',
      resourceIdentifier: (p) => [`task:${p.id}`],  // resource declaration drives scheduling
      schedulingStrategy: 'serial',                  // same-task operations queue up
    },

    // Optimistic update: instant feedback, auto-rollback on failure
    optimistic: {
      enabled: true,
      apply: (payload) => {
        const task = store.tasks.find(t => t.id === payload.id)
        const snapshot = { ...task }
        task.completed = true
        return snapshot
      },
      rollback: (snapshot) => {
        Object.assign(store.tasks.find(t => t.id === snapshot.id), snapshot)
      },
    },

    request: { method: 'POST', url: (p) => `/api/tasks/${p.id}/complete` },

    // Write back state after the server confirms
    commit: async (result, payload) => {
      Object.assign(store.tasks.find(t => t.id === payload.id), result)
    },
  },
})
```

The UI layer stays exactly as it is — Vue, React, Svelte all work; components just
dispatch intent:

```typescript
function completeTask(id: string) {
  pipeline.dispatch('task.complete', { id })
}
```

### Pluggable executors: declarative instructions for any transport (v0.3.0)

`request` is HTTP-shaped; apps that don't speak HTTP (Electron IPC, WebSocket
RPC, ...) register their own executor and get the same declarative experience:

```typescript
import { registerExecutor } from 'front-cpu'

// register once (or inject per instance via PipelineConfig.executors)
registerExecutor('ipc', (config: { channel: string }, payload, _ctx, signal) =>
  ipcRenderer.invoke(config.channel, payload)   // pass `signal` through where supported
)

// instructions declare which executor to use; `config` is opaque to the library
registerISA({
  'doc.save': {
    meta: {
      resourceIdentifier: (p) => [`doc:${p.path}`],
      schedulingStrategy: 'serial',
    },
    executor: 'ipc',
    config: { channel: 'doc/save' },
  },
})
```

Execution bodies are one-of-three with precedence `executor > request > execute`;
`request` is conceptually the built-in HTTP executor, and `execute` remains the
inline escape hatch.

---

## Scheduling Strategies

### out-of-order (default): maximum parallelism

```typescript
pipeline.dispatch('task.fetch', { id: 1 })
pipeline.dispatch('task.fetch', { id: 2 })
pipeline.dispatch('task.fetch', { id: 3 })
// all three fire simultaneously
```

> Since v0.2.0 the code matches the docs: the default really is out-of-order
> (previously the code silently defaulted to serial). If you relied on the old
> behavior, call `setDefaultSchedulingStrategy('serial')`.

### serial: strict ordering

```typescript
meta: { schedulingStrategy: 'serial' }

pipeline.dispatch('task.update', { id: 1, name: 'A' })
pipeline.dispatch('task.update', { id: 1, name: 'B' })
// B waits for A — write order is guaranteed
```

### latest: keep only the newest (search scenarios)

```typescript
meta: { schedulingStrategy: 'latest' }

pipeline.dispatch('search', { query: 'h' })
pipeline.dispatch('search', { query: 'he' })
pipeline.dispatch('search', { query: 'hello' })
// stale requests are auto-cancelled; only 'hello' lands
```

> Known limitations: a cancelled old instruction briefly keeps its locks until its
> cleanup completes; old instructions still in the pending queue are not cancelled
> (only active ones are).

### read-write: reader-writer locks

```typescript
meta: { schedulingStrategy: 'read-write' }

// reads run in parallel; writes are exclusive —
// they wait for all reads and block subsequent ones
```

### Semantics fine print

- **Instructions that declare no resources are never constrained** —
  a `resourceIdentifier` returning `[]` means unlimited concurrency.
- **Multi-resource instructions take the first resource's strategy** and apply it
  to all of their resources.
- **`resourceIdentifier` must be pure**: the library calls it exactly once per
  instruction lifecycle and caches the result.
- **Cancellation is cooperative**: cancel/timeout only guarantees the result is
  discarded and the promise rejected — whether the underlying side effect actually
  stops depends on your `execute` checking
  `context.instruction.abortController.signal` (declarative `request` is wired
  automatically).

---

## Interrupt System

For SSE, WebSocket, file watchers, and other external events. Three verbs:
external sources **raise** interrupts, the per-pipeline **InterruptController**
routes them to **registered ISRs** (interrupt service routines); when an
instruction reaches a terminal state, the pipeline delivers a
**CompletionNotice** to ISRs that opted in.

```typescript
// 1. Event source (SSE receiver, file watcher, ...) — raise
eventSource.onmessage = (msg) => {
  const e = JSON.parse(msg.data)
  pipeline.interrupts.raise({
    type: `sse.${e.event_type}`,        // routing key, wildcard-matchable
    source: 'sse',
    data: e.payload,
    correlationId: e.correlation_id,    // echoed back by the server, if any
    resourceIds: [`task:${e.task_id}`], // same namespace as ISA resourceIdentifier
  })
}

// 2. Application (store) — register an ISR; dedup is YOUR business logic
const seenIds = new Set<string>()
pipeline.interrupts.register({
  name: 'task-store',
  events: 'sse.task.*',                 // which interrupts this ISR handles
  instructions: 'task.*',               // opt-in: completion notices for these instructions
  onCompletion: (notice) => {
    if (notice.status === 'committed') seenIds.add(notice.correlationId)
  },
  onInterrupt: (event) => {
    if (event.correlationId && seenIds.delete(event.correlationId)) return // exact local echo
    pipeline.dispatch('task.sync', event.data)
  },
})
```

Deduplication is **not** built into the controller, and the library ships
**no dedup helpers** — it is project-specific business logic inside your ISR,
and it should use **exact criteria, never heuristics** (time-window guessing
fails silently). Every project has its own exact test: with a server that
echoes correlation ids, use an exact-match table (above); for sources that
carry no identity (file watchers), compare the event content against your
in-memory state — local writes update the state *before* dispatching, so there
is no registration step and no race: equal content means no new information,
skip. ISRs run in microtasks with error isolation: one throwing ISR never
affects the others, nor the event source.

---

## Lifecycle Guarantees (v0.2.0)

Engine-level hard guarantees, independent of whether your code is well-behaved:

- **Exactly one terminal state**: every instruction reaches exactly one of
  committed / failed / cancelled, and the dispatch promise settles exactly once —
  even if an internal pipeline stage throws.
- **Locks always release**: resource lock release sits on the finally path; no
  failure mode leaves a deadlock behind.
- **Completion-notice ordering**: the CompletionNotice is delivered after the
  promise settles — the `await dispatch()` caller always sees the result before
  ISRs are notified.
- **Completion-driven scheduling**: finishing an instruction immediately schedules
  the next one (event-driven); the 16ms tick is only a fallback heartbeat, so
  serial queues have no polling latency.
- **Commit failure = instruction failure**: a throwing commit rolls back the
  optimistic update, rejects the promise, and counts as failed.
- **Reset aborts**: `reset()` fires the abort signal of every in-flight
  instruction; late zombie completions cannot pollute post-reset counters or
  notifications.
- **Timeout aborts**: a timed-out instruction also aborts its underlying
  execution — no zombie keeps running to break serial semantics.

---

## Per-Pipeline Configuration (multi-instance / test isolation)

Global APIs (`registerISA` / `setHttpClient` / …) act as **global defaults**;
when you need isolation (multiple pipelines, micro-frontends, unit tests), every
dependency can be injected per instance:

```typescript
const pipeline = new Pipeline({
  isa: myISA,                                  // per-instance instruction set
  resourceStrategies: [                        // per-instance scheduling
    { pattern: 'task:*', strategy: 'serial' },
  ],
  correlationIdGenerator: { generate: () => crypto.randomUUID() },
  httpClient: myClient,
  logging: { cpuEventCollector: myCollector }, // per-instance logging
})
```

Instance-first, global-fallback: slots you don't inject fall back to the global
settings; two instances never see each other.

---

## 5-Stage Pipeline Architecture

```
dispatch ──▶ IF fetch ──▶ SCH schedule ──▶ EX execute ──▶ RES respond ──▶ WB write back
              gen IDs      conflict          request/        success/        commit /
              call source  detection,        custom logic,   failure         rollback,
                           issue or queue    timeout+abort                   completion notice
```

Plus **INT (interrupts)**: the inbound event channel outside the five
instruction stages.

---

## What It Is Not

| Not a... | Relationship |
|----------|--------------|
| State manager | Complementary. FrontCPU owns the write path (side effects); Pinia/Zustand own the read path (state projection) — natural CQRS |
| Request cache | Complementary-to-replacement. TanStack Query optimizes *reads* (caching, refetching); FrontCPU governs *writes* (ordering, conflicts, rollback). Read-heavy apps may only need Query |
| Redux middleware | Replaces the flow-control role of thunk/saga, but doesn't take over your store |
| Backend job queue | This is an in-browser, in-memory scheduler — no persistence, no cross-process |

---

## Enable Debugging (Optional)

The core package contains no debugging code. Switch to the debug entry when needed:

```typescript
import { Pipeline, cpuConsole, cpuLogger, ConsoleLevel } from 'front-cpu/debug'

cpuConsole.setLevel(ConsoleLevel.VERBOSE)   // SILENT/MINIMAL/NORMAL/VERBOSE/DEBUG
cpuConsole.setFilter(['task.update'])        // only watch specific instructions

cpuLogger.getCorrelationTrace('corr-xxx')    // full causal chain of one operation (incl. interrupt echoes)
cpuLogger.analyzeInstructionPerformance('task.update')  // p50/p95/p99
cpuLogger.analyzeInterrupts()                // interrupt stats: dispatched/spurious/dedup hits
cpuLogger.analyzeThroughput()                // throughput & pipeline utilization
```

---

## API Reference

### Pipeline

```typescript
const pipeline = new Pipeline({
  maxConcurrency: 10,     // max parallel executions
  tickInterval: 16,       // fallback heartbeat (normal scheduling is event-driven)
  // per-instance dependency injection: see above
})

pipeline.start() / stop() / reset()

const result = await pipeline.dispatch('type', payload, source?, { tags })
pipeline.flush('tag')                     // cancel by tag (cooperative — see fine print)
pipeline.getInstructionsByTags(['tag'])

pipeline.interrupts.register({ name, events, onInterrupt, instructions?, onCompletion? })
pipeline.interrupts.raise({ type, source, data, correlationId?, resourceIds? })
```

### Instruction Definition

```typescript
registerISA({
  'instruction.type': {
    meta: {
      description: string,
      category: 'task' | 'debug' | 'schedule' | 'system' | 'area',
      resourceIdentifier: (payload) => Array<string | { id, mode: 'read' | 'write' }>,
      priority?: number,                    // 0-10
      timeout?: number,                     // ms; timeout aborts the underlying execution
      schedulingStrategy?: 'out-of-order' | 'serial' | 'latest' | 'read-write',
    },

    executor?: string,                      // name of a registered executor (declarative, any transport)
    config?: unknown,                       // executor-specific config, opaque to the library
    request?: { method, url, body },        // the built-in HTTP executor
    execute?: (payload, context) => any,    // inline escape hatch (cancellation is cooperative)
    // one-of-three, precedence: executor > request > execute

    validate?: (payload, context) => Promise<boolean>,
    optimistic?: { enabled, apply, rollback },
    commit?: (result, payload, context, snapshot) => void,
  },
})
```

---

## Development

```bash
pnpm install        # install dependencies
pnpm dev            # start the playground (localhost:3000) — includes a real
                    # file-watcher interrupt chain demo
pnpm build          # build
pnpm test           # test
pnpm bench          # benchmark
```

## Documentation

- [API Reference](./docs/API.md)
- [Architecture Deep Dive](./docs/ARCHITECTURE.md)
- [ISA Development Guide](./docs/ISA_GUIDE.md)
- [Changelog](./CHANGELOG.md) (0.2.0 contains one behavior change — see migration note)
- [中文文档](./README.zh-CN.md)

## License

MIT
