## 备忘录：无 `isLoading` / `isError` 的 UI 状态实现

### 背景

传统前端通常会在每个页面维护很多本地状态：

- `isLoading`
- `isError`
- `errorMessage`
- `isSaving`
- `isSubmitting`

这些状态容易和真实请求状态脱节，导致 UI 状态漂移（例如请求结束了但 loading 没关）。

---

### 本次实现目标

在 FrontCPU 中通过“指令状态”直接驱动 UI，减少页面侧手工布尔状态：

- loading 由流水线状态推导
- 按钮 loading 由标签（tag）推导
- error 由指令执行结果直接展示

---

### 已落地演示（Playground）

新增页面：

- `playground/views/LoadingStateDemo.vue`

新增 ISA：

- `playground/isa/loadingStateDemo.ts`

新增导航入口：

- `playground/App.vue` -> `No isLoading/isError`

---

### 核心实现要点

#### 1) 全局 Busy：基于 `pipeline.status`

```ts
const pipelineBusy = computed(
  () => status.value.schPendingSize + status.value.schActiveSize > 0
)
```

#### 2) 按钮 Busy：基于 `tags`

```ts
const saveBusy = computed(
  () => pipeline.getInstructionsByTags(["demo:save"]).length > 0
)
```

#### 3) 错误展示：基于指令失败结果

```ts
try {
  await pipeline.dispatch("demo.loading.save", payload, "user", { tags: ["demo:save"] })
} catch (error: any) {
  // 直接显示错误，不维护额外 isError 标志
  lastResult.value = { kind: "error", message: error?.message ?? "未知错误" }
}
```

---

### 实际收益

- 页面状态源收敛到“指令状态”本身
- 降低手工布尔状态维护成本
- 并发场景（多个请求同时进行）更容易保证一致性
- 便于扩展到全局监控、日志、调试面板

---

### 适用边界

以下场景仍可保留局部 UI 状态（非请求生命周期）：

- 输入框 focus/hover
- 折叠面板开关
- 动画播放状态

建议原则：**请求生命周期状态交给 FrontCPU，纯视觉交互状态留在组件本地。**

---

### 后续建议

可在 `Pipeline` 继续补充便捷 API（可选）：

- `pipeline.isBusy()`
- `pipeline.isTagBusy(tag: string)`

这样业务侧可进一步减少重复 `computed` 写法。

