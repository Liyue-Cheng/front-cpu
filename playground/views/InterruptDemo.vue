<template>
  <div class="interrupt-demo">
    <div class="page-header">
      <h1>⚡ 中断系统演示（真实文件链路）</h1>
      <p class="subtitle">
        磁盘真文件 playground/fs-demo/demo.txt · 真 chokidar 监视器 · 完整数据链：
        写盘 → 监视器检测 → raise 中断 → 中断控制器 → ISR
      </p>
    </div>

    <div class="info-card">
      <h3>💡 两条写入路径，一条事件链路</h3>
      <p>
        两个按钮都往同一个本地文件追加一行，监视器都会检测到、都会 raise 中断。区别在 ISR 侧——
        去重不在控制器里、库也不提供去重工具，它是 ISR 内的<strong>业务逻辑</strong>，零启发式：
        <strong>走流水线的写入</strong>在 dispatch 之前先更新本机状态（编辑器即真相源），
        回声事件到达时 ISR 比对"盘上内容"与"本机状态"，一致 = 无信息增量，跳过；
        <strong>绕过流水线的写入</strong>没有更新本机状态，比对不一致 = 真正的外部修改，由 ISR 同步进回显。
        确定性比对没有 TTL、没有误判窗口，也没有"登记是否赶在事件之前"的时序竞争。
      </p>
    </div>

    <div class="grid">
      <!-- 写入操作区 -->
      <div class="panel">
        <h3>① 往真文件追加一行</h3>
        <div class="row col">
          <button class="btn primary" @click="appendViaInstruction">
            通过指令追加（内部修改 → 回声应被去重）
          </button>
          <button class="btn warn" @click="appendBypassing">
            绕过流水线直接追加（外部修改 → 应被处理）
          </button>
        </div>
        <div v-if="lastNotice" class="notice-card">
          <div class="notice-title">最近一条 CompletionNotice</div>
          <div class="kv"><span>instructionType</span><code>{{ lastNotice.instructionType }}</code></div>
          <div class="kv">
            <span>status</span>
            <code :class="`status-${lastNotice.status}`">{{ lastNotice.status }}</code>
          </div>
          <div class="kv"><span>resourceIds</span><code>{{ lastNotice.resourceIds.join(', ') }}</code></div>
          <div class="kv"><span>duration</span><code>{{ lastNotice.duration }}ms</code></div>
        </div>
      </div>

      <!-- 文件回显 -->
      <div class="panel">
        <h3>
          ② 文件回显（demo.txt）
          <span v-if="lastUpdateSource" class="update-source">最近更新来源：{{ lastUpdateSource }}</span>
        </h3>
        <pre class="file-content">{{ fileContent || '（文件为空）' }}</pre>
      </div>

      <!-- 注册表视图 -->
      <div class="panel">
        <h3>③ ISR 注册表</h3>
        <div v-for="isr in isrViews" :key="isr.name" class="isr-row">
          <div class="isr-info">
            <span class="isr-name">{{ isr.name }}</span>
            <span class="isr-patterns">events: {{ isr.events }}</span>
            <span v-if="isr.instructions" class="isr-patterns">instructions: {{ isr.instructions }}</span>
            <span class="isr-desc">{{ isr.desc }}</span>
          </div>
          <button
            class="btn small"
            :class="registeredNames.includes(isr.name) ? 'danger-outline' : 'primary'"
            @click="toggleISR(isr.name)"
          >
            {{ registeredNames.includes(isr.name) ? '注销' : '注册' }}
          </button>
        </div>
        <div class="row wrap extras">
          <button class="btn small" @click="raiseSpurious">raise 伪中断</button>
          <button class="btn small danger-outline" @click="raiseToFlaky">raise demo.error.boom（错误隔离）</button>
        </div>
      </div>

      <!-- 实时日志流 -->
      <div class="panel log-panel">
        <h3>
          ④ 数据链路日志
          <button class="btn small" @click="logs = []">清空</button>
        </h3>
        <div class="log-stream">
          <div v-for="(log, i) in logs" :key="i" class="log-line" :class="`log-${log.kind}`">
            <span class="log-time">{{ log.time }}</span>
            <span class="log-tag">{{ log.tag }}</span>
            <span class="log-msg">{{ log.message }}</span>
          </div>
          <div v-if="logs.length === 0" class="log-empty">还没有日志——点 ① 里的按钮试试</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  cpuEventCollector,
  cpuConsole,
  type CompletionNotice,
} from "../../src/debug";
import { InterruptDemoISA } from "../isa/interruptDemo";

setCorrelationIdGenerator({
  generate: () => `corr-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
});

registerISA(InterruptDemoISA);

const pipeline = new Pipeline({ tickInterval: 16, maxConcurrency: 10 });

// ---------- 状态 ----------
const lastNotice = ref<CompletionNotice | null>(null);
const fileContent = ref("");
const lastUpdateSource = ref("");
const registeredNames = ref<string[]>([]);
const logs = ref<Array<{ time: string; tag: string; message: string; kind: string }>>([]);
let internalCounter = 0;
let externalCounter = 0;

function log(tag: string, message: string, kind = "info") {
  const now = new Date();
  const time = `${now.toLocaleTimeString("en-GB")}.${String(now.getMilliseconds()).padStart(3, "0")}`;
  logs.value.unshift({ time, tag, message, kind });
  if (logs.value.length > 200) logs.value.pop();
}

async function refreshContent() {
  const res = await fetch("/__fs-demo/content");
  fileContent.value = (await res.json()).content;
}

// ---------- ISR 定义 ----------
// 去重是 ISR 内的业务逻辑，零启发式：比对"盘上内容"与"本机已知状态"。
// 本机写入在 dispatch 前先更新本机状态（编辑器即真相源），所以没有登记步骤、
// 没有时序竞争——事件无论先到后到，比对结果都正确。

const isrDefs: Record<
  string,
  { events: string; instructions?: string; desc: string; make: () => void }
> = {
  "doc-store (状态比对去重)": {
    events: "fs.doc.*",
    instructions: "demo.*",
    desc: "盘上内容 = 本机状态 → 无信息增量跳过；不一致才是真正的外部修改",
    make: () =>
      pipeline.interrupts.register({
        name: "doc-store (状态比对去重)",
        events: "fs.doc.*",
        instructions: "demo.*",
        onCompletion: (notice) => {
          lastNotice.value = notice;
          log(
            "Pipeline→ISR",
            `完成通知: ${notice.instructionType} → ${notice.status} (res=[${notice.resourceIds}])`,
            "notice"
          );
        },
        onInterrupt: (event) => {
          const data = event.data as { content: string };
          if (data.content === fileContent.value) {
            // 业务逻辑去重命中：确定性比对，无 TTL、无误判窗口
            log("doc-store", "盘上内容与本机状态一致——无信息增量，跳过（业务逻辑去重）", "suppressed");
            cpuEventCollector.onInterruptDeduplicated("state-compare", "demo.txt");
            cpuConsole.onInterruptDeduplicated("state-compare", "demo.txt");
            return;
          }
          fileContent.value = data.content;
          lastUpdateSource.value = "外部修改 → 中断服务程序同步";
          log("doc-store", "外部修改！执行中断处理：把文件内容同步进界面", "handled");
        },
      }),
  },
  "bare-isr (不去重)": {
    events: "fs.doc.*",
    desc: "对照组：不做去重，每条事件都报告",
    make: () =>
      pipeline.interrupts.register({
        name: "bare-isr (不去重)",
        events: "fs.doc.*",
        onInterrupt: (event) => {
          log("bare-isr", `收到 ${event.type}（无去重，内部外部一律报告）`, "handled");
        },
      }),
  },
  "flaky-isr (故意抛错)": {
    events: "demo.error.*",
    desc: "onInterrupt 必定抛错——验证错误隔离",
    make: () =>
      pipeline.interrupts.register({
        name: "flaky-isr (故意抛错)",
        events: "demo.error.*",
        onInterrupt: () => {
          log("flaky-isr", "我要抛错了（看 error-watcher 是否不受影响）", "error");
          throw new Error("flaky ISR boom");
        },
      }),
  },
  "error-watcher": {
    events: "demo.error.*",
    desc: "和 flaky 监听同一事件——flaky 抛错后它应照常执行",
    make: () =>
      pipeline.interrupts.register({
        name: "error-watcher",
        events: "demo.error.*",
        onInterrupt: (event) => {
          log("error-watcher", `照常收到 ${event.type}——错误隔离生效`, "handled");
        },
      }),
  },
};

const isrViews = Object.entries(isrDefs).map(([name, def]) => ({
  name,
  events: def.events,
  instructions: def.instructions,
  desc: def.desc,
}));

function refreshRegistered() {
  registeredNames.value = pipeline.interrupts.getRegisteredNames();
}

function toggleISR(name: string) {
  if (registeredNames.value.includes(name)) {
    pipeline.interrupts.unregister(name);
    log("registry", `注销 ISR: ${name}`, "info");
  } else {
    isrDefs[name].make();
    log("registry", `注册 ISR: ${name}`, "info");
  }
  refreshRegistered();
}

// ---------- 两条写入路径 ----------
async function appendViaInstruction() {
  const text = `[内部] 第 ${++internalCounter} 次指令写入 @ ${new Date().toLocaleTimeString("en-GB")}`;
  // 🔑 本机状态先行（编辑器即真相源）：在 dispatch 之前更新状态，
  // 之后无论回声事件先到后到，状态比对都正确——没有登记步骤就没有竞争
  fileContent.value = fileContent.value + text + "\n";
  lastUpdateSource.value = "本机指令写入（状态先行，写盘随后）";
  log("dispatch", "本机状态已更新 → dispatch demo.appendDoc → 流水线 → 写盘", "info");
  try {
    await pipeline.dispatch("demo.appendDoc", { text });
    log("dispatch", "promise 已 resolve——监视器的回声到达时与本机状态比对应一致", "info");
  } catch (err) {
    log("dispatch", `promise 被 reject: ${(err as Error).message}，回读磁盘纠正本机状态`, "error");
    await refreshContent(); // 写盘失败时本机状态与磁盘分叉，回读纠正
  }
}

async function appendBypassing() {
  const text = `[外部] 第 ${++externalCounter} 次直接写入 @ ${new Date().toLocaleTimeString("en-GB")}`;
  log("bypass", "绕过流水线直接 POST 写盘（模拟外部程序改文件）", "warn");
  await fetch("/__fs-demo/append", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  // 注意：这里故意不更新回显——回显应当由"监视器 → 中断 → ISR"这条链路来更新
}

// ---------- 其他演示 ----------
function raiseSpurious() {
  const matched = pipeline.interrupts.raise({
    type: "ws.unknown.event",
    source: "websocket",
    data: {},
  });
  log("触发中断", `ws.unknown.event → ${matched} 个 ISR 接收（伪中断，控制台有 warn）`, "warn");
}

function raiseToFlaky() {
  const matched = pipeline.interrupts.raise({
    type: "demo.error.boom",
    source: "test",
    data: {},
  });
  log("触发中断", `demo.error.boom → ${matched} 个 ISR 接收`, "raise");
}

// ---------- 文件监视器事件入口（链路的关键一环） ----------
function onWatcherEvent(data: { file: string; content: string; mtime: number }) {
  log("file-watcher", "chokidar 检测到 demo.txt 变更 → 触发中断（外部中断）", "raise");
  const matched = pipeline.interrupts.raise({
    type: "fs.doc.changed",
    source: "file-watcher",
    data,
    resourceIds: ["doc:demo.txt"], // 文件事件没有 correlationId，去重靠资源通道
  });
  log("控制器", `收到中断 fs.doc.changed → 转交 ${matched} 个 ISR`, "raise");
}

// ---------- 生命周期 ----------
onMounted(async () => {
  pipeline.start();
  Object.values(isrDefs).forEach((def) => def.make());
  refreshRegistered();
  await refreshContent();

  if (import.meta.hot) {
    import.meta.hot.on("fs-demo:changed", onWatcherEvent);
    log("system", "Pipeline 已启动，文件监视器链路已接通（vite HMR 通道）", "info");
  } else {
    log("system", "非 dev server 环境，文件监视器链路不可用", "error");
  }
});

onUnmounted(() => {
  if (import.meta.hot) {
    import.meta.hot.off("fs-demo:changed", onWatcherEvent);
  }
  pipeline.stop();
});
</script>

<style scoped>
.interrupt-demo {
  padding: 32px;
  height: 100vh;
  overflow-y: auto;
  color: #e0e0ec;
}

.page-header h1 {
  font-size: 28px;
  margin-bottom: 4px;
}

.subtitle {
  color: #9d9db3;
  margin-bottom: 20px;
}

.info-card {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 16px 20px;
  margin-bottom: 20px;
  line-height: 1.7;
}

.info-card h3 {
  margin-bottom: 8px;
}

.info-card code {
  color: #9ccfd8;
}

.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  padding-bottom: 32px;
}

.panel {
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  padding: 16px 20px;
}

.panel h3 {
  margin-bottom: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.update-source {
  font-size: 12px;
  font-weight: 400;
  color: #d8a657;
}

.log-panel {
  grid-column: 1 / -1;
}

.row {
  display: flex;
  gap: 8px;
  align-items: stretch;
}

.row.col {
  flex-direction: column;
}

.row.wrap {
  flex-wrap: wrap;
}

.extras {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}

.btn {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 8px;
  color: #e0e0ec;
  padding: 10px 14px;
  cursor: pointer;
  font-size: 13px;
}

.btn:hover {
  background: rgba(255, 255, 255, 0.15);
}

.btn.primary {
  background: #4a6cf7;
  border-color: #4a6cf7;
}

.btn.warn {
  border-color: #d8a657;
  color: #d8a657;
  background: rgba(216, 166, 87, 0.08);
}

.btn.danger-outline {
  border-color: #e06c75;
  color: #e06c75;
}

.btn.small {
  padding: 4px 10px;
  font-size: 12px;
}

.notice-card {
  margin-top: 12px;
  background: rgba(0, 0, 0, 0.25);
  border-radius: 8px;
  padding: 12px;
  font-size: 13px;
}

.notice-title {
  color: #9d9db3;
  margin-bottom: 8px;
}

.kv {
  display: flex;
  justify-content: space-between;
  padding: 2px 0;
}

.kv span {
  color: #9d9db3;
}

.kv code {
  color: #9ccfd8;
}

code.status-committed {
  color: #98c379;
}

code.status-failed {
  color: #e06c75;
}

code.status-cancelled {
  color: #9d9db3;
}

.file-content {
  background: rgba(0, 0, 0, 0.35);
  border-radius: 8px;
  padding: 12px;
  height: 200px;
  overflow-y: auto;
  font-family: 'Cascadia Mono', Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.7;
  white-space: pre-wrap;
  color: #b8b8cc;
}

.isr-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}

.isr-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.isr-name {
  font-weight: 600;
}

.isr-patterns {
  font-family: monospace;
  font-size: 12px;
  color: #9ccfd8;
}

.isr-desc {
  font-size: 12px;
  color: #9d9db3;
}

.log-stream {
  background: rgba(0, 0, 0, 0.35);
  border-radius: 8px;
  padding: 12px;
  height: 320px;
  overflow-y: auto;
  font-family: 'Cascadia Mono', Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.8;
}

.log-line {
  display: flex;
  gap: 10px;
}

.log-time {
  color: #6e6a86;
  flex-shrink: 0;
}

.log-tag {
  color: #c4a7e7;
  flex-shrink: 0;
  min-width: 120px;
}

.log-info .log-msg {
  color: #b8b8cc;
}

.log-raise .log-msg {
  color: #9ccfd8;
}

.log-handled .log-msg {
  color: #98c379;
}

.log-suppressed .log-msg {
  color: #d8a657;
}

.log-notice .log-msg {
  color: #4a9ff7;
}

.log-warn .log-msg {
  color: #d8a657;
}

.log-error .log-msg {
  color: #e06c75;
}

.log-empty {
  color: #6e6a86;
  text-align: center;
  padding-top: 40px;
}
</style>
