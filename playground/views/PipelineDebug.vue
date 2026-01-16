<template>
  <div class="pipeline-debug">
    <div class="page-header">
      <h1>🚀 CPU流水线调试器</h1>
      <div class="header-controls">
        <button @click="handleStart" :disabled="isRunning">
          <Play :size="16" />
          启动
        </button>
        <button @click="handleStop" :disabled="!isRunning">
          <Pause :size="16" />
          停止
        </button>
        <button @click="handleReset">
          <RotateCcw :size="16" />
          重置
        </button>
      </div>
    </div>

    <!-- 流水线状态卡片 -->
    <div class="pipeline-status">
      <div class="status-card">
        <div class="status-icon if">IF</div>
        <div class="status-info">
          <div class="status-label">缓冲区</div>
          <div class="status-value">{{ status.ifBufferSize }}</div>
        </div>
      </div>
      <div class="status-arrow">→</div>
      <div class="status-card">
        <div class="status-icon sch">SCH</div>
        <div class="status-info">
          <div class="status-label">Pending</div>
          <div class="status-value">{{ status.schPendingSize }}</div>
          <div class="status-label">Active</div>
          <div class="status-value">{{ status.schActiveSize }}</div>
        </div>
      </div>
      <div class="status-arrow">→</div>
      <div class="status-card">
        <div class="status-icon ex">EX</div>
        <div class="status-info">
          <div class="status-label">执行中</div>
          <div class="status-value">{{ status.schActiveSize }}</div>
        </div>
      </div>
      <div class="status-arrow">→</div>
      <div class="status-card">
        <div class="status-icon res">RES</div>
        <div class="status-info">
          <div class="status-label">响应中</div>
          <div class="status-value">-</div>
        </div>
      </div>
      <div class="status-arrow">→</div>
      <div class="status-card">
        <div class="status-icon wb">WB</div>
        <div class="status-info">
          <div class="status-label">已完成</div>
          <div class="status-value">{{ status.totalCompleted }}</div>
          <div class="status-label">失败</div>
          <div class="status-value error">{{ status.totalFailed }}</div>
        </div>
      </div>
    </div>

    <!-- 快速测试 -->
    <div class="quick-actions">
      <h2>快速测试</h2>
      <div class="action-buttons">
        <button @click="testQuickSuccess">
          <Zap :size="16" />
          立即成功
        </button>
        <button @click="testDelay">
          <Clock :size="16" />
          延迟2秒
        </button>
        <button @click="testFail">
          <X :size="16" />
          必定失败
        </button>
        <button @click="testConflict">
          <Lock :size="16" />
          资源冲突
        </button>
        <button @click="testBatch">
          <Layers :size="16" />
          批量测试（10个）
        </button>
      </div>
    </div>

    <!-- 日志面板 -->
    <div class="logs-panel">
      <h2>执行日志</h2>
      <div class="logs">
        <div
          v-for="log in logs"
          :key="log.id"
          class="log-entry"
          :class="log.type"
        >
          <span class="log-time">{{ log.time }}</span>
          <span class="log-message">{{ log.message }}</span>
        </div>
        <div v-if="logs.length === 0" class="empty-logs">
          暂无日志，点击上方按钮开始测试
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
import { Play, Pause, RotateCcw, Zap, Clock, X, Lock, Layers } from "lucide-vue-next";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  type PipelineStatus,
} from "../../src/debug";
import { PipelineDebugISA } from "../isa/pipelineDebug";

// 简单的 correlation ID 生成器
const correlationIdGenerator = {
  generate: () =>
    `corr-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
};

// 初始化
setCorrelationIdGenerator(correlationIdGenerator);
registerISA(PipelineDebugISA);

const pipeline = new Pipeline({
  tickInterval: 16,
  maxConcurrency: 10,
});

// 状态
const isRunning = ref(false);
const status = ref<PipelineStatus>({
  ifBufferSize: 0,
  schPendingSize: 0,
  schActiveSize: 0,
  totalCompleted: 0,
  totalFailed: 0,
  totalCancelled: 0,
});

interface LogEntry {
  id: string;
  time: string;
  message: string;
  type: "success" | "error" | "info";
}

const logs = ref<LogEntry[]>([]);

// 方法
function handleStart() {
  pipeline.start();
  isRunning.value = true;
  addLog("流水线已启动", "info");
}

function handleStop() {
  pipeline.stop();
  isRunning.value = false;
  addLog("流水线已停止", "info");
}

function handleReset() {
  pipeline.reset();
  isRunning.value = false;
  logs.value = [];
  addLog("流水线已重置", "info");
}

function addLog(message: string, type: "success" | "error" | "info" = "info") {
  const now = new Date();
  logs.value.unshift({
    id: `log-${Date.now()}-${Math.random()}`,
    time: now.toLocaleTimeString(),
    message,
    type,
  });
  if (logs.value.length > 100) {
    logs.value = logs.value.slice(0, 100);
  }
}

async function testQuickSuccess() {
  try {
    addLog("发送：立即成功测试", "info");
    await pipeline.dispatch("test.quick_success", { id: Date.now() });
    addLog("✓ 立即成功测试完成", "success");
  } catch (error) {
    addLog(`✗ 测试失败: ${error}`, "error");
  }
}

async function testDelay() {
  try {
    addLog("发送：延迟2秒测试", "info");
    await pipeline.dispatch("test.delayed", { delay: 2000, id: Date.now() });
    addLog("✓ 延迟测试完成", "success");
  } catch (error) {
    addLog(`✗ 测试失败: ${error}`, "error");
  }
}

async function testFail() {
  try {
    addLog("发送：失败测试", "info");
    await pipeline.dispatch("test.fail", {});
  } catch (error) {
    addLog(`✗ 测试失败（预期）: ${error}`, "error");
  }
}

async function testConflict() {
  addLog("发送：2个资源冲突测试", "info");
  pipeline.dispatch("test.conflict", { delay: 1000 }).then(() => {
    addLog("✓ 冲突测试 1 完成", "success");
  });
  pipeline.dispatch("test.conflict", { delay: 500 }).then(() => {
    addLog("✓ 冲突测试 2 完成（需等待）", "success");
  });
}

async function testBatch() {
  addLog("发送：10个批量测试", "info");
  const promises: Promise<unknown>[] = [];
  for (let i = 0; i < 10; i++) {
    promises.push(pipeline.dispatch("test.quick_success", { id: i }));
  }
  await Promise.all(promises);
  addLog("✓ 批量测试全部完成", "success");
}

// 订阅状态更新
let unsubscribe: (() => void) | null = null;

onMounted(() => {
  unsubscribe = pipeline.status.subscribe((newStatus) => {
    status.value = newStatus;
  });
  status.value = pipeline.status.value;
  
  // 自动启动
  handleStart();
});

onUnmounted(() => {
  if (unsubscribe) {
    unsubscribe();
  }
  pipeline.stop();
});
</script>

<style scoped>
.pipeline-debug {
  padding: 32px;
  height: 100%;
  overflow-y: auto;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 32px;
}

.page-header h1 {
  font-size: 32px;
  font-weight: 700;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

.header-controls {
  display: flex;
  gap: 12px;
}

button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  border-radius: 8px;
  font-weight: 500;
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.05);
  color: #fff;
}

button:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
  border-color: #667eea;
  transform: translateY(-2px);
}

button:active:not(:disabled) {
  transform: translateY(0);
}

button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* 流水线状态 */
.pipeline-status {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 32px;
  padding: 24px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  overflow-x: auto;
}

.status-card {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px 20px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 12px;
  min-width: 140px;
}

.status-icon {
  width: 56px;
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  font-weight: 700;
  font-size: 16px;
  color: white;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

.status-icon.if {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
}

.status-icon.sch {
  background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%);
}

.status-icon.ex {
  background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%);
}

.status-icon.res {
  background: linear-gradient(135deg, #43e97b 0%, #38f9d7 100%);
}

.status-icon.wb {
  background: linear-gradient(135deg, #fa709a 0%, #fee140 100%);
}

.status-info {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.status-label {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.6);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.status-value {
  font-size: 24px;
  font-weight: 700;
  color: #fff;
}

.status-value.error {
  color: #ff6b6b;
}

.status-arrow {
  font-size: 28px;
  color: rgba(255, 255, 255, 0.3);
  user-select: none;
}

/* 快速操作 */
.quick-actions {
  margin-bottom: 32px;
  padding: 24px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.quick-actions h2 {
  font-size: 18px;
  font-weight: 600;
  margin-bottom: 20px;
  color: #fff;
}

.action-buttons {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

/* 日志面板 */
.logs-panel {
  padding: 24px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.logs-panel h2 {
  font-size: 18px;
  font-weight: 600;
  margin-bottom: 20px;
  color: #fff;
}

.logs {
  max-height: 400px;
  overflow-y: auto;
  font-family: 'Monaco', 'Consolas', monospace;
  font-size: 13px;
}

.log-entry {
  padding: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  display: flex;
  gap: 16px;
  transition: background 0.2s;
}

.log-entry:hover {
  background: rgba(255, 255, 255, 0.02);
}

.log-entry.success {
  background: rgba(76, 175, 80, 0.1);
  border-left: 3px solid #4caf50;
}

.log-entry.error {
  background: rgba(244, 67, 54, 0.1);
  border-left: 3px solid #f44336;
}

.log-entry.info {
  background: rgba(33, 150, 243, 0.05);
  border-left: 3px solid #2196f3;
}

.log-time {
  color: rgba(255, 255, 255, 0.5);
  min-width: 90px;
  font-size: 12px;
}

.log-message {
  flex: 1;
  color: #fff;
}

.empty-logs {
  text-align: center;
  padding: 60px 20px;
  color: rgba(255, 255, 255, 0.3);
  font-size: 14px;
}

/* 滚动条样式 */
.logs::-webkit-scrollbar {
  width: 8px;
}

.logs::-webkit-scrollbar-track {
  background: rgba(255, 255, 255, 0.05);
  border-radius: 4px;
}

.logs::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.2);
  border-radius: 4px;
}

.logs::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.3);
}
</style>

