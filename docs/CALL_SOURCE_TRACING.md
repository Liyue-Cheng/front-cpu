## 指令来源追踪（修复版实现说明）

本文档说明 FrontCPU 在发布为 npm 包后，针对“指令来源追踪”问题的最终修复方案与接入方式。

### 1. 问题背景

修复前，来源追踪主要依赖运行时 `Error.stack`。  
当项目通过 npm 引用 FrontCPU 并运行在 Vite 下时，调用栈前几帧通常是：

- `node_modules/.vite/deps/chunk-*.js:xxx`

导致控制台展示的来源经常指向 Vite 预打包 chunk，而不是业务代码（`src/...`）。

### 2. 最终方案（双层架构）

修复后采用两层策略：

- **第一层（优先）**：编译期注入来源（Vite 插件）
- **第二层（兜底）**：运行时解析调用栈

这样可以兼顾准确性与兼容性。

---

### 3. 第一层：编译期注入（`front-cpu/vite`）

FrontCPU 提供了 Vite 插件入口：

```ts
import { frontCpuCallSourcePlugin } from "front-cpu/vite";
```

插件会在构建/开发时改写 `Pipeline.dispatch(...)` 调用，把来源信息注入到 `options.callSource`。

示意：

```ts
// before
pipeline.dispatch("task.update", payload);

// after (conceptual)
pipeline.dispatch(
  "task.update",
  payload,
  undefined,
  {
    callSource: {
      file: "src/views/TaskList.ts",
      line: 128,
      column: 17,
      raw: "compile-time"
    }
  }
);
```

#### 插件行为

- 支持导入来源：
  - `front-cpu`
  - `front-cpu/debug`
- 识别 `new Pipeline(...)` 创建的实例变量
- 改写 2/3/4 参数形式的 `dispatch(...)`
- 若调用方已显式传入 `options.callSource`，不会覆盖
- 默认仅在开发阶段启用（`apply: "serve"`）

#### 插件参数

`frontCpuCallSourcePlugin(options?)` 支持：

- `enabled?: boolean`
- `packageNames?: string[]`
- `apply?: "serve" | "build" | "all"`

---

### 4. 第二层：运行时兜底

`Pipeline.dispatch(...)` 现在优先使用注入值：

- `options.callSource ?? captureCallSource(1)`

即：

- 有编译期注入时，直接使用注入来源
- 未注入时，回退到运行时栈解析

因此对旧项目保持兼容，不会因为没接插件而失效。

---

### 5. 运行时栈解析增强点

为了提升 fallback 稳定性，`stack-parser` 做了以下增强：

- 改为从右向左解析 `...:line:column`，规避 `http://` 与 Windows 盘符误判
- 改进路径清洗与识别：
  - `node_modules/.vite/deps/...`
  - `@fs/E:/...`
  - `?t=...` 查询参数
- 候选帧选择优先业务代码（`src/...`、`.vue`、`.ts`、`.tsx` 等），弱化依赖 chunk

---

### 6. API 与类型变更

新增类型：

- `DispatchOptions`（定义于 `src/types.ts`）
- 已从 `src/index.ts` 导出

新增可选字段：

- `callSource?: CallSource`

该变更为向后兼容，不破坏既有调用。

---

### 7. 推荐接入方式（Vite）

```ts
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { frontCpuCallSourcePlugin } from "front-cpu/vite";

export default defineConfig({
  plugins: [
    vue(),
    frontCpuCallSourcePlugin()
  ]
});
```

若当前 FrontCPU 版本还未提供 `front-cpu/vite`，可在应用侧动态导入并优雅回退。

---

### 8. 验证清单

接入后建议验证：

1. 在业务代码（`src/...`）触发 `pipeline.dispatch(...)`
2. 查看 CPU 控制台来源输出
3. 确认来源定位到业务文件行号，而不是 `.vite/deps/chunk-*.js`
4. 关闭插件后，运行时 fallback 仍可工作

---

### 9. 相关源码位置

- `src/plugins/vite-call-source.ts`
- `src/vite.ts`
- `src/Pipeline.ts`
- `src/logging/stack-parser.ts`
- `src/types.ts`

测试文件：

- `tests/unit/vite-call-source-plugin.test.ts`
- `tests/unit/stack-parser.test.ts`
- `tests/unit/Pipeline.test.ts`

