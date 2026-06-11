# FrontCPU

> 前端副作用的声明式执行引擎：**声明资源，并发自取。**
>
> 每个有副作用的操作注册为一条指令、声明自己要碰哪些资源，剩下的——并发还是排队、
> 取消旧请求、读写锁、完整的生命周期追踪——由五阶流水线推导出来。

```typescript
registerISA({
  'task.update': {
    meta: { resourceIdentifier: (p) => [`task:${p.id}`] },  // 声明资源
    request: { method: 'PUT', url: (p) => `/api/tasks/${p.id}` },
    commit: async (result) => { store.tasks[result.id] = result },
  },
})

pipeline.dispatch('task.update', { id: 1, data })  // 调度器接管一切
```

---

## 前端异步的困境

每个前端开发者都经历过：

```javascript
console.log('开始请求...')
console.log('这里执行了吗？')
console.log('为什么这里没执行？？？')
console.log('fuck')
```

**竞态条件**——用户快速切换标签，三个请求乱序返回，界面显示的是最先回来的而不是最后点的。
**写入乱序**——`updateUser(Alice)` 和 `updateUser(Bob)` 谁先到服务器全凭网络心情。
**可观测性为零**——请求发出去了吗？卡在哪？乐观更新回滚了吗？这个 bug 怎么复现？

生态对这些问题的回答是碎片化的：读缓存找 TanStack Query，搜索竞态找 takeLatest，
串行化找 p-queue，取消自己手搓 AbortController。每个问题一个库，每个库一套心智模型。

**FrontCPU 的回答：这些全是同一个问题——数据依赖调度。而 CPU 在几十年前就解决了它。**

现代 CPU 不会一条一条傻傻执行指令：它分析指令间的依赖，无冲突的并行、有冲突的排队、
全程追踪每条指令的状态。你的前端应用也应该这样。

---

## 三个核心价值

### 1. 声明式并发控制——竞态不是靠小心避免的，是被声明掉的

每条指令通过 `resourceIdentifier` 声明自己访问哪些资源，调度器据此自动推导执行顺序。
四种策略覆盖所有场景（详见[调度策略](#调度策略)）：

| 策略 | 行为 | 典型场景 |
|------|------|----------|
| `out-of-order`（默认） | 无冲突即并发 | 独立读写 |
| `serial` | 同资源严格排队 | 同一实体的连续写入 |
| `latest` | 自动取消旧指令 | 搜索框、自动保存 |
| `read-write` | 读共享、写互斥 | 读多写少 |

你不再写"防抖、上锁、取消上一个请求"这类代码——你声明数据依赖，引擎推导执行计划。

### 2. ISA 中央注册表——高内聚、低耦合的结构装置

所有副作用都是注册表里一条**有名字的指令**：

- **高内聚**：一个操作的请求配置、乐观更新、提交逻辑、调度声明聚在同一条指令定义里，
  不再散落在组件、service、store 三处。
- **低耦合**：UI 层只 `dispatch('task.complete', {id})` 表达意图，不 import 任何服务；
  换后端、改重试策略、加乐观更新，UI 一行不动。
- **可审计、可演进**：项目里发生过什么副作用，`grep registerISA` 一目了然；
  新功能 = 注册一条新指令，diff 形态统一。
- **AI 时代的红利**：对编写代码的 agent 来说，中央注册表给出**唯一正确答案**——
  不会发明第七种发请求的方式。代码库主要由 AI 编写时，结构的强约定本身就是生产力。

### 3. 完整因果闭环——出站指令 + 入站中断

指令是出站方向（应用 → 世界），中断系统是入站方向（世界 → 应用），完成通知把两者缝合：

```
本机指令完成 ──CompletionNotice──▶ ISR 登记 ──▶ 外部回声事件 ──▶ 识别并抑制
外部真实事件 ──raise──▶ 中断控制器 ──▶ ISR 执行同步
```

SSE、WebSocket、文件监视器的事件统一从 `pipeline.interrupts.raise()` 进入，按注册表
路由给中断服务程序（ISR）；correlationId 贯穿两侧，一次操作的完整因果链可以用
`cpuLogger.getCorrelationTrace()` 整条查出来。详见[中断系统](#中断系统)。

### 附赠：零代码可观测性

所有副作用过同一个咽喉的副产品——你一行日志不写，自动获得：

```
[指令成功] 14:32:15.456 task.update 333ms 📍 src/views/TaskList.vue:42
  ├─ 📝 指令参数: { id: 1, data: { name: 'test' } }
  ├─ 📥 后端返回: { id: 1, name: 'test', updatedAt: '...' }
  ├─ 💾 WB阶段: commit() 执行成功
  └─ 流水线阶段:
       IF→SCH  0ms
       SCH→EX  2ms
       EX→WB ██████ 331ms
       总耗时: 333ms
```

毫秒级时间戳、可点击跳转的调用源、各阶段耗时可视化、失败自动展开 + 智能建议、
唯一指令 ID 与关联 ID。五档日志级别，生产构建零体积（调试系统在独立入口 `front-cpu/debug`）。

---

## 安装与快速开始

```bash
npm install front-cpu
```

```typescript
import { Pipeline, setHttpClient, registerISA } from 'front-cpu'

// 1. 配置 HTTP 客户端（声明式 request 用；纯 execute 项目可跳过）
setHttpClient({
  get: (url, config) => fetch(url, config).then(r => r.json()),
  post: (url, data, config) =>
    fetch(url, { method: 'POST', body: JSON.stringify(data), ...config })
      .then(r => r.json()),
})

// 2. 定义指令集
registerISA({
  'user.fetch': {
    meta: {
      description: '获取用户信息',
      resourceIdentifier: (p) => [`user:${p.id}`],
    },
    request: { method: 'GET', url: (p) => `/api/users/${p.id}` },
    commit: async (result) => { store.user = result },
  },
})

// 3. 创建并启动流水线
const pipeline = new Pipeline({ maxConcurrency: 10 })
pipeline.start()

// 4. 提交指令
const user = await pipeline.dispatch('user.fetch', { id: 1 })
```

完整的指令定义（乐观更新、自定义 execute、调度策略）：

```typescript
registerISA({
  'task.complete': {
    meta: {
      description: '完成任务',
      category: 'task',
      resourceIdentifier: (p) => [`task:${p.id}`],  // 资源声明，调度依据
      schedulingStrategy: 'serial',                  // 同一任务的操作串行
    },

    // 乐观更新：立即反馈，失败自动回滚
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

    // 服务器确认后写回状态
    commit: async (result, payload) => {
      Object.assign(store.tasks.find(t => t.id === payload.id), result)
    },
  },
})
```

UI 层保持原样——Vue、React、Svelte 都行，组件只负责 dispatch 意图：

```typescript
function completeTask(id: string) {
  pipeline.dispatch('task.complete', { id })
}
```

### 可插拔 executor：任意 transport 的声明式指令（v0.3.0）

`request` 是 HTTP 形状的；不打 HTTP 的应用（Electron IPC、WebSocket RPC、…）
注册自己的 executor，就能拿到同级的声明式体验：

```typescript
import { registerExecutor } from 'front-cpu'

// 注册一次（或 PipelineConfig.executors 按实例注入）
registerExecutor('ipc', (config: { channel: string }, payload, _ctx, signal) =>
  ipcRenderer.invoke(config.channel, payload)   // signal 可透传给支持取消的调用
)

// 指令声明用哪个 executor；config 由 executor 自行解释，库只透传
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

执行体三选一，优先级 `executor > request > execute`；`request` 概念上就是内置的
HTTP executor，`execute` 仍是内联逃生舱。

---

## 调度策略

### out-of-order（默认）：最大并行

```typescript
pipeline.dispatch('task.fetch', { id: 1 })
pipeline.dispatch('task.fetch', { id: 2 })
pipeline.dispatch('task.fetch', { id: 3 })
// 三个请求同时发出
```

> v0.2.0 起代码与文档对齐为默认 out-of-order（此前代码隐式默认 serial）。
> 依赖旧行为请显式 `setDefaultSchedulingStrategy('serial')`。

### serial：严格串行

```typescript
meta: { schedulingStrategy: 'serial' }

pipeline.dispatch('task.update', { id: 1, name: 'A' })
pipeline.dispatch('task.update', { id: 1, name: 'B' })
// B 等待 A 完成后才执行，写入顺序有保证
```

### latest：只保留最新（搜索场景）

```typescript
meta: { schedulingStrategy: 'latest' }

pipeline.dispatch('search', { query: 'h' })
pipeline.dispatch('search', { query: 'he' })
pipeline.dispatch('search', { query: 'hello' })
// 旧请求自动取消，只有 'hello' 的结果会落地
```

> 已知限制：被取消的旧指令在清理流程完成前会短暂占锁；
> 仍在 pending 队列里的旧指令不会被取消（只取消执行中的）。

### read-write：读写锁

```typescript
meta: { schedulingStrategy: 'read-write' }

// 多个读并行；写独占——等所有读完成，并阻塞后续读
```

### 语义细则

- **不声明资源的指令不受任何调度约束**——`resourceIdentifier` 返回 `[]` 即无限并发。
- **多资源指令取第一个资源的策略**，套用到该指令的全部资源。
- **`resourceIdentifier` 必须是纯函数**：库对每条指令全生命周期只调用一次并缓存结果。
- **取消是协作式的**：取消/超时只保证"结果被丢弃、promise 被 reject"；底层副作用是否
  真正中止，取决于你的 `execute` 是否检查 `context.instruction.abortController.signal`
  （声明式 `request` 已自动接入）。

---

## 中断系统

处理 SSE、WebSocket、文件监视器等外部事件。三个动词：外部源 **raise** 中断，
实例级**中断控制器**按注册表路由给**中断服务程序（ISR）**；指令到达终态时，
流水线把**完成通知（CompletionNotice）**送达声明了关心的 ISR。

```typescript
// 1. 事件源（SSE 接收点、文件监视器……）—— raise
eventSource.onmessage = (msg) => {
  const e = JSON.parse(msg.data)
  pipeline.interrupts.raise({
    type: `sse.${e.event_type}`,        // 路由键，支持通配匹配
    source: 'sse',
    data: e.payload,
    correlationId: e.correlation_id,    // 服务端回传的关联 ID（如有）
    resourceIds: [`task:${e.task_id}`], // 与 ISA resourceIdentifier 同命名空间
  })
}

// 2. 应用（store）—— 注册 ISR；去重是你的业务逻辑
const seenIds = new Set<string>()
pipeline.interrupts.register({
  name: 'task-store',
  events: 'sse.task.*',                 // 本 ISR 处理哪些中断
  instructions: 'task.*',               // opt-in：关心哪些指令的完成通知
  onCompletion: (notice) => {
    if (notice.status === 'committed') seenIds.add(notice.correlationId)
  },
  onInterrupt: (event) => {
    if (event.correlationId && seenIds.delete(event.correlationId)) return // 本机回声，精确命中
    pipeline.dispatch('task.sync', event.data)
  },
})
```

去重**不**内置在控制器里，库也**不提供任何去重工具**——它是 ISR 内项目特定的
业务逻辑，而且应该用**确定性判据，不用启发式**（时间窗口猜测有静默误判）。
每个项目都有自己的精确判据：服务端回传 correlationId 的场景用精确匹配表（如上）；
文件监视器这类事件不带关联 ID 的场景，比对"事件内容 vs 本机内存状态"——本机写入
前状态已先行更新，所以没有登记步骤、没有时序竞争，一致即无信息增量、跳过。
ISR 在微任务中执行并做错误隔离：一个 ISR 抛错不影响其他 ISR，也不影响事件源。

---

## 生命周期保证（v0.2.0）

这些是引擎层面的硬保证，不依赖你的代码写得对：

- **终态唯一**：每条指令恰好到达一个终态（committed / failed / cancelled），
  dispatch 返回的 promise 恰好 settle 一次——即使引擎内部阶段抛错。
- **锁必释放**：资源锁的释放在 finally 路径上，任何失败模式都不会留下死锁。
- **完成通知时序**：CompletionNotice 在 promise settle 之后送达——
  `await dispatch()` 的调用方总是先看到结果，ISR 后收到通知。
- **完成即调度**：指令完成立即调度下一条（事件驱动），16ms tick 只是兜底心跳；
  serial 队列没有轮询延迟。
- **commit 失败 = 指令失败**：commit 抛错会回滚乐观更新、reject promise、计入失败。
- **reset 即中止**：`reset()` 触发所有 in-flight 指令的 abort 信号；
  迟到的僵尸收尾不会污染 reset 之后的计数与通知。
- **超时即中止**：指令超时同时触发 abort，不留僵尸执行打穿 serial 语义。

---

## 实例级配置（多 Pipeline / 测试隔离）

全局 API（`registerISA` / `setHttpClient` / …）语义是"全局默认值"；
需要隔离时（多实例、微前端、单元测试），一切依赖都可以按实例注入：

```typescript
const pipeline = new Pipeline({
  isa: myISA,                                  // 实例级指令集
  resourceStrategies: [                        // 实例级调度策略
    { pattern: 'task:*', strategy: 'serial' },
  ],
  correlationIdGenerator: { generate: () => crypto.randomUUID() },
  httpClient: myClient,
  logging: { cpuEventCollector: myCollector }, // 实例级日志
})
```

实例优先、全局兜底：不注入的槽位回落到全局设置，两个实例互不可见。

---

## 五级流水线架构

```
dispatch ──▶ IF 取指 ──▶ SCH 调度 ──▶ EX 执行 ──▶ RES 响应 ──▶ WB 写回
              生成ID      资源冲突      请求/逻辑    成败判定     commit/回滚
              关联ID      检测发射      超时取消                  完成通知
```

- **IF**：生成指令 ID 与关联 ID，捕获调用源
- **SCH**：按资源声明与策略决定发射或排队（读写锁表）
- **EX**：执行声明式请求或自定义逻辑，超时与取消控制
- **RES**：成败判定
- **WB**：成功调 commit、失败回滚乐观更新；发出完成通知

外加 **INT（中断）**：不属于指令五阶段的入站事件通道。

---

## 它不是什么

| 它不是 | 关系 |
|--------|------|
| 状态管理器 | 互补。FrontCPU 管写路径（副作用），Pinia/Zustand 管读路径（状态投影）——天然 CQRS |
| 请求缓存 | 互补偏替代。TanStack Query 优化"读"（缓存、重取），FrontCPU 治理"写"（顺序、冲突、回滚）；只读多写少的应用用 Query 就够 |
| Redux middleware | 替代 thunk/saga 的流控职责，但不接管 store |
| 后端任务队列 | 这是浏览器内存里的调度器，不持久化、不跨进程 |

---

## 启用调试（可选）

核心包不含调试代码。需要时换 debug 入口：

```typescript
import { Pipeline, cpuConsole, cpuLogger, ConsoleLevel } from 'front-cpu/debug'

cpuConsole.setLevel(ConsoleLevel.VERBOSE)   // SILENT/MINIMAL/NORMAL/VERBOSE/DEBUG
cpuConsole.setFilter(['task.update'])        // 只看特定指令

cpuLogger.getCorrelationTrace('corr-xxx')    // 一次操作的完整因果链（含中断回声）
cpuLogger.analyzeInstructionPerformance('task.update')  // p50/p95/p99
cpuLogger.analyzeInterrupts()                // 中断统计：分发/伪中断/去重命中
cpuLogger.analyzeThroughput()                // 吞吐与流水线利用率
```

---

## API 速览

### Pipeline

```typescript
const pipeline = new Pipeline({
  maxConcurrency: 10,     // 最大并发数
  tickInterval: 16,       // 兜底心跳间隔（常规调度是事件驱动的）
  // 实例级依赖注入见上文
})

pipeline.start() / stop() / reset()

const result = await pipeline.dispatch('type', payload, source?, { tags })
pipeline.flush('tag')                     // 按标签取消（协作式，见调度语义细则）
pipeline.getInstructionsByTags(['tag'])

pipeline.interrupts.register({ name, events, onInterrupt, instructions?, onCompletion? })
pipeline.interrupts.raise({ type, source, data, correlationId?, resourceIds? })
```

### 指令定义

```typescript
registerISA({
  'instruction.type': {
    meta: {
      description: string,
      category: 'task' | 'debug' | 'schedule' | 'system' | 'area',
      resourceIdentifier: (payload) => Array<string | { id, mode: 'read' | 'write' }>,
      priority?: number,                    // 0-10
      timeout?: number,                     // 毫秒；超时会 abort 底层执行
      schedulingStrategy?: 'out-of-order' | 'serial' | 'latest' | 'read-write',
    },

    executor?: string,                      // 已注册 executor 的名字（声明式，任意 transport）
    config?: unknown,                       // executor 专属配置，库不解释只透传
    request?: { method, url, body },        // 内置 HTTP executor
    execute?: (payload, context) => any,    // 内联逃生舱（取消是协作式的）
    // 三选一，优先级 executor > request > execute

    validate?: (payload, context) => Promise<boolean>,
    optimistic?: { enabled, apply, rollback },
    commit?: (result, payload, context, snapshot) => void,
  },
})
```

---

## 开发

```bash
pnpm install        # 安装依赖
pnpm dev            # 启动 playground (localhost:3000)，含中断系统真实文件链路演示
pnpm build          # 构建
pnpm test           # 测试
pnpm bench          # 性能测试
```

## 文档

- [API 文档](./docs/API.md)
- [架构详解](./docs/ARCHITECTURE.md)
- [指令集开发指南](./docs/ISA_GUIDE.md)
- [变更日志](./CHANGELOG.md)（0.2.0 含一项行为变更，见迁移说明）

## License

MIT
