<template>
  <div class="loading-state-demo">
    <div class="page-header">
      <h1>⚡ 无状态标志 Loading/Error 演示</h1>
      <p class="subtitle">
        通过 FrontCPU 的指令状态与标签追踪，直接驱动 UI，不维护传统 isLoading / isError 布尔变量
      </p>
    </div>

    <div class="info-card">
      <h3>实现要点</h3>
      <ul>
        <li><strong>全局忙碌态</strong>：由 <code>pipeline.status</code> 推导</li>
        <li><strong>按钮 loading</strong>：由 <code>pipeline.getInstructionsByTags()</code> 推导</li>
        <li><strong>错误展示</strong>：直接来自指令失败结果，不维护 <code>isError</code></li>
      </ul>
    </div>

    <div class="grid">
      <section class="card">
        <h2>资料编辑</h2>
        <div class="field">
          <label>昵称</label>
          <input v-model="form.nickname" type="text" placeholder="输入昵称" />
        </div>
        <div class="field">
          <label>个人简介</label>
          <textarea v-model="form.bio" rows="3" placeholder="输入简介" />
        </div>

        <div class="actions">
          <button class="btn primary" :disabled="saveBusy" @click="submitSave">
            <span v-if="saveBusy" class="spinner" />
            <span>{{ saveBusy ? "保存中..." : "保存（成功路径）" }}</span>
          </button>
          <button class="btn danger" :disabled="failBusy" @click="submitFail">
            <span v-if="failBusy" class="spinner" />
            <span>{{ failBusy ? "请求中..." : "保存（失败路径）" }}</span>
          </button>
        </div>
      </section>

      <section class="card">
        <h2>状态快照</h2>
        <div class="status-list">
          <div class="status-item">
            <span>全局 Busy</span>
            <strong :class="{ on: pipelineBusy }">{{ pipelineBusy ? "YES" : "NO" }}</strong>
          </div>
          <div class="status-item">
            <span>保存按钮 Busy（tag: {{ SAVE_TAG }}）</span>
            <strong :class="{ on: saveBusy }">{{ saveBusy ? "YES" : "NO" }}</strong>
          </div>
          <div class="status-item">
            <span>失败按钮 Busy（tag: {{ FAIL_TAG }}）</span>
            <strong :class="{ on: failBusy }">{{ failBusy ? "YES" : "NO" }}</strong>
          </div>
          <div class="status-item">
            <span>调度 Pending / Active</span>
            <strong>{{ status.schPendingSize }} / {{ status.schActiveSize }}</strong>
          </div>
          <div class="status-item">
            <span>累计成功 / 失败</span>
            <strong>{{ status.totalCompleted }} / {{ status.totalFailed }}</strong>
          </div>
        </div>
      </section>
    </div>

    <section class="card result">
      <h2>最后一次结果（无 isError 标志）</h2>
      <div v-if="lastResult.kind === 'idle'" class="result-idle">
        暂无执行结果，点击上方按钮开始。
      </div>
      <div v-else :class="['result-box', lastResult.kind]">
        <div class="result-head">
          <strong>{{ lastResult.kind === "success" ? "SUCCESS" : "ERROR" }}</strong>
          <span>{{ lastResult.time }}</span>
        </div>
        <p>{{ lastResult.message }}</p>
      </div>
    </section>

    <section class="card logs">
      <h2>指令日志</h2>
      <div v-if="logs.length === 0" class="empty">暂无日志</div>
      <div v-else class="log-list">
        <div v-for="log in logs" :key="log.id" :class="['log-item', log.state]">
          <span class="time">{{ log.time }}</span>
          <span class="action">{{ log.action }}</span>
          <span class="detail">{{ log.detail }}</span>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from "vue";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  type PipelineStatus,
} from "../../src/debug";
import { LoadingStateDemoISA } from "../isa/loadingStateDemo";

const SAVE_TAG = "demo:save";
const FAIL_TAG = "demo:fail";

setCorrelationIdGenerator({
  generate: () => `corr-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
});
registerISA(LoadingStateDemoISA);

const pipeline = new Pipeline({
  tickInterval: 16,
  maxConcurrency: 8,
});

const form = reactive({
  nickname: "Moon",
  bio: "I use instruction state as UI state.",
});

const status = ref<PipelineStatus>({
  ifBufferSize: 0,
  schPendingSize: 0,
  schActiveSize: 0,
  totalCompleted: 0,
  totalFailed: 0,
  totalCancelled: 0,
});

const logs = ref<
  Array<{ id: string; time: string; action: string; state: "pending" | "success" | "error"; detail: string }>
>([]);

const lastResult = ref<
  | { kind: "idle"; message: string; time: string }
  | { kind: "success"; message: string; time: string }
  | { kind: "error"; message: string; time: string }
>({
  kind: "idle",
  message: "",
  time: "",
});

const pipelineBusy = computed(() => status.value.schPendingSize + status.value.schActiveSize > 0);

const saveBusy = computed(() => {
  // 依赖 status，确保队列变化时触发重算
  void status.value.schPendingSize;
  void status.value.schActiveSize;
  return pipeline.getInstructionsByTags([SAVE_TAG]).length > 0;
});

const failBusy = computed(() => {
  void status.value.schPendingSize;
  void status.value.schActiveSize;
  return pipeline.getInstructionsByTags([FAIL_TAG]).length > 0;
});

function nowTime(): string {
  return new Date().toLocaleTimeString();
}

function addPendingLog(id: string, action: string): void {
  logs.value.unshift({
    id,
    time: nowTime(),
    action,
    state: "pending",
    detail: "执行中...",
  });
}

function updateLog(
  id: string,
  state: "success" | "error",
  detail: string
): void {
  const target = logs.value.find((l) => l.id === id);
  if (!target) return;
  target.state = state;
  target.detail = detail;
  target.time = nowTime();
}

async function runAction(type: "demo.loading.save" | "demo.loading.fail", tag: string): Promise<void> {
  const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const action = type === "demo.loading.save" ? "保存请求" : "失败请求";
  addPendingLog(id, action);

  try {
    const result = await pipeline.dispatch(
      type,
      { nickname: form.nickname, bio: form.bio, requestId: id },
      "user",
      { tags: [tag] }
    );

    lastResult.value = {
      kind: "success",
      message: `${action}完成，耗时 ${result.latency}ms`,
      time: nowTime(),
    };
    updateLog(id, "success", `完成（${result.latency}ms）`);
  } catch (error: any) {
    lastResult.value = {
      kind: "error",
      message: error?.message || "未知错误",
      time: nowTime(),
    };
    updateLog(id, "error", error?.message || "未知错误");
  }
}

function submitSave(): void {
  runAction("demo.loading.save", SAVE_TAG);
}

function submitFail(): void {
  runAction("demo.loading.fail", FAIL_TAG);
}

let unsubscribe: (() => void) | null = null;

onMounted(() => {
  pipeline.start();
  status.value = pipeline.status.value;
  unsubscribe = pipeline.status.subscribe((s) => {
    status.value = s;
  });
});

onUnmounted(() => {
  if (unsubscribe) unsubscribe();
  pipeline.stop();
});
</script>

<style scoped>
.loading-state-demo {
  padding: 32px;
  height: 100%;
  overflow-y: auto;
}

.page-header h1 {
  font-size: 30px;
  font-weight: 700;
  color: #fff;
  margin-bottom: 10px;
}

.subtitle {
  color: rgba(255, 255, 255, 0.7);
}

.info-card {
  margin-top: 18px;
  margin-bottom: 20px;
  padding: 16px 18px;
  border-radius: 12px;
  border: 1px solid rgba(129, 140, 248, 0.35);
  background: rgba(129, 140, 248, 0.1);
}

.info-card h3 {
  color: #fff;
  margin-bottom: 10px;
}

.info-card ul {
  color: rgba(255, 255, 255, 0.85);
  padding-left: 20px;
  line-height: 1.7;
}

.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  margin-bottom: 16px;
}

.card {
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  padding: 18px;
}

.card h2 {
  color: #fff;
  font-size: 18px;
  margin-bottom: 14px;
}

.field {
  margin-bottom: 12px;
}

.field label {
  display: block;
  color: rgba(255, 255, 255, 0.75);
  margin-bottom: 6px;
  font-size: 13px;
}

.field input,
.field textarea {
  width: 100%;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.15);
  background: rgba(0, 0, 0, 0.2);
  color: #fff;
  padding: 10px 12px;
}

.field textarea {
  resize: vertical;
}

.actions {
  display: flex;
  gap: 10px;
  margin-top: 14px;
}

.btn {
  border: 1px solid transparent;
  border-radius: 8px;
  padding: 10px 14px;
  color: #fff;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn.primary {
  background: #4f46e5;
}

.btn.danger {
  background: #dc2626;
}

.spinner {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-top-color: #fff;
  animation: spin 0.8s linear infinite;
}

.status-list {
  display: grid;
  gap: 10px;
}

.status-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: rgba(255, 255, 255, 0.85);
  border-bottom: 1px dashed rgba(255, 255, 255, 0.12);
  padding-bottom: 8px;
}

.status-item strong {
  color: #fff;
}

.status-item strong.on {
  color: #22c55e;
}

.result-idle {
  color: rgba(255, 255, 255, 0.6);
}

.result-box {
  border-radius: 10px;
  padding: 12px;
  border: 1px solid transparent;
}

.result-box.success {
  background: rgba(34, 197, 94, 0.1);
  border-color: rgba(34, 197, 94, 0.45);
}

.result-box.error {
  background: rgba(239, 68, 68, 0.1);
  border-color: rgba(239, 68, 68, 0.45);
}

.result-head {
  display: flex;
  justify-content: space-between;
  color: #fff;
  margin-bottom: 8px;
}

.result-box p {
  color: rgba(255, 255, 255, 0.9);
}

.logs .empty {
  color: rgba(255, 255, 255, 0.6);
}

.log-list {
  display: grid;
  gap: 8px;
}

.log-item {
  display: grid;
  grid-template-columns: 90px 90px 1fr;
  gap: 10px;
  font-size: 12px;
  padding: 9px 10px;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.9);
}

.log-item.pending {
  background: rgba(59, 130, 246, 0.16);
}

.log-item.success {
  background: rgba(34, 197, 94, 0.16);
}

.log-item.error {
  background: rgba(239, 68, 68, 0.16);
}

.time {
  color: rgba(255, 255, 255, 0.6);
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 1100px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
</style>

