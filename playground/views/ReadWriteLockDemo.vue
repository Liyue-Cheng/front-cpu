<template>
  <div class="rw-demo">
    <div class="page-header">
      <h1>📖 读写锁调度演示</h1>
      <p class="subtitle">读可并发，写需独占</p>
    </div>

    <div class="info-card">
      <h3>💡 规则说明</h3>
      <ul>
        <li>读请求可并发执行（read shared）</li>
        <li>写请求需要独占资源（write exclusive）</li>
        <li>写执行期间会阻塞新的读</li>
      </ul>
    </div>

    <div class="control-panel">
      <div class="panel-section">
        <h3>🎛️ 操作面板</h3>
        <div class="action-buttons">
          <button @click="sendReads" class="action-btn read">
            <BookOpen :size="16" />
            并发读取 3 次
          </button>
          <button @click="sendWrite" class="action-btn write">
            <PenSquare :size="16" />
            写入一次
          </button>
          <button @click="runMixedScenario" class="action-btn mix">
            <Shuffle :size="16" />
            读写混合测试
          </button>
        </div>
      </div>

      <div class="panel-section">
        <h3>📊 实时状态</h3>
        <div class="stats-grid">
          <div class="stat-item">
            <span class="label">读 Active</span>
            <span class="value">{{ activeStats.read }}</span>
          </div>
          <div class="stat-item">
            <span class="label">写 Active</span>
            <span class="value warning">{{ activeStats.write }}</span>
          </div>
          <div class="stat-item">
            <span class="label">读 Pending</span>
            <span class="value">{{ pendingStats.read }}</span>
          </div>
          <div class="stat-item">
            <span class="label">写 Pending</span>
            <span class="value warning">{{ pendingStats.write }}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="logs-panel">
      <div class="panel-header">
        <h3>📝 执行日志</h3>
        <button @click="logs = []" class="clear-btn">清空</button>
      </div>
      <div class="logs-list">
        <div v-for="log in logs" :key="log.id" class="log-item" :class="log.type">
          <span class="log-time">{{ log.time }}</span>
          <span class="log-message">{{ log.message }}</span>
        </div>
        <div v-if="logs.length === 0" class="empty-logs">暂无日志</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
import { BookOpen, PenSquare, Shuffle } from "lucide-vue-next";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  registerResourceStrategies,
} from "../../src/debug";
import { ReadWriteLockDemoISA } from "../isa/readWriteLockDemo";

const correlationIdGenerator = {
  generate: () => `corr-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
};

setCorrelationIdGenerator(correlationIdGenerator);

registerResourceStrategies([
  {
    pattern: "rw:*",
    strategy: "read-write",
    description: "读写锁调度",
  },
]);

registerISA(ReadWriteLockDemoISA);

const pipeline = new Pipeline({
  tickInterval: 16,
  maxConcurrency: 10,
});

const logs = ref<Array<{ id: string; time: string; message: string; type: string }>>([]);
const activeStats = ref({ read: 0, write: 0 });
const pendingStats = ref({ read: 0, write: 0 });

function addLog(message: string, type: "info" | "success" | "warning" | "error" = "info") {
  logs.value.unshift({
    id: `log-${Date.now()}-${Math.random()}`,
    time: new Date().toLocaleTimeString(),
    message,
    type,
  });

  if (logs.value.length > 80) {
    logs.value = logs.value.slice(0, 80);
  }
}

function summarizeStats() {
  const active = pipeline.getSCHActiveInstructions();
  const pending = pipeline.getSCHPendingQueue();

  activeStats.value = {
    read: active.filter((i) => i.type === "rw.read").length,
    write: active.filter((i) => i.type === "rw.write").length,
  };
  pendingStats.value = {
    read: pending.filter((i) => i.type === "rw.read").length,
    write: pending.filter((i) => i.type === "rw.write").length,
  };
}

async function sendReads() {
  addLog("发送 3 个读请求（同一资源）", "info");
  const promises: Promise<any>[] = [];
  for (let i = 0; i < 3; i++) {
    const delay = 900 + i * 200;
    promises.push(
      pipeline
        .dispatch("rw.read", { key: "doc-1", delay })
        .then(() => addLog(`✓ 读请求 ${i + 1} 完成`, "success"))
        .catch((error) => addLog(`✗ 读请求 ${i + 1} 失败: ${error.message}`, "error"))
    );
  }
  await Promise.allSettled(promises);
}

async function sendWrite() {
  addLog("发送 1 个写请求（同一资源）", "info");
  try {
    await pipeline.dispatch("rw.write", { key: "doc-1", delay: 1500 });
    addLog("✓ 写请求完成", "success");
  } catch (error: any) {
    addLog(`✗ 写请求失败: ${error.message}`, "error");
  }
}

async function runMixedScenario() {
  addLog("开始读写混合测试：读×2 → 写×1 → 读×1", "warning");
  pipeline.dispatch("rw.read", { key: "doc-1", delay: 1200 });
  pipeline.dispatch("rw.read", { key: "doc-1", delay: 1000 });
  setTimeout(() => {
    pipeline.dispatch("rw.write", { key: "doc-1", delay: 1400 });
  }, 100);
  setTimeout(() => {
    pipeline.dispatch("rw.read", { key: "doc-1", delay: 800 });
  }, 200);
}

let statusInterval: number | null = null;

onMounted(() => {
  pipeline.start();
  statusInterval = window.setInterval(summarizeStats, 120);
  addLog("读写锁演示页面已加载", "success");
});

onUnmounted(() => {
  if (statusInterval) {
    clearInterval(statusInterval);
  }
  pipeline.stop();
});
</script>

<style scoped>
.rw-demo {
  padding: 32px;
  height: 100%;
  overflow-y: auto;
}

.page-header {
  margin-bottom: 24px;
}

.page-header h1 {
  font-size: 32px;
  font-weight: 700;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  margin-bottom: 8px;
}

.subtitle {
  color: rgba(255, 255, 255, 0.6);
  font-size: 16px;
}

.info-card {
  padding: 20px;
  background: linear-gradient(135deg, rgba(102, 126, 234, 0.1) 0%, rgba(118, 75, 162, 0.1) 100%);
  border: 1px solid rgba(102, 126, 234, 0.3);
  border-radius: 12px;
  margin-bottom: 32px;
}

.info-card h3 {
  font-size: 16px;
  font-weight: 600;
  color: #fff;
  margin-bottom: 12px;
}

.info-card ul {
  list-style: none;
  padding: 0;
}

.info-card li {
  color: rgba(255, 255, 255, 0.8);
  margin-bottom: 8px;
  font-size: 14px;
}

.control-panel {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  margin-bottom: 32px;
}

.panel-section {
  padding: 24px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.panel-section h3 {
  font-size: 16px;
  font-weight: 600;
  color: #fff;
  margin-bottom: 16px;
}

.action-buttons {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.action-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.action-btn.read {
  background: linear-gradient(135deg, #4caf50, #45a049);
  color: white;
}

.action-btn.write {
  background: linear-gradient(135deg, #ff9800, #f57c00);
  color: white;
}

.action-btn.mix {
  background: linear-gradient(135deg, #2196f3, #1976d2);
  color: white;
}

.action-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

.stat-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 8px;
}

.label {
  color: rgba(255, 255, 255, 0.7);
  font-size: 13px;
}

.value {
  color: #fff;
  font-weight: 600;
}

.value.warning {
  color: #f59e0b;
}

.logs-panel {
  background: rgba(255, 255, 255, 0.03);
  border-radius: 12px;
  padding: 24px;
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.panel-header h3 {
  font-size: 18px;
  font-weight: 600;
  color: #fff;
}

.clear-btn {
  padding: 6px 12px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;
}

.clear-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}

.logs-list {
  max-height: 320px;
  overflow-y: auto;
}

.log-item {
  display: flex;
  gap: 12px;
  padding: 8px 12px;
  border-radius: 6px;
  margin-bottom: 4px;
  font-family: "Monaco", "Consolas", monospace;
  font-size: 12px;
}

.log-item.info {
  background: rgba(33, 150, 243, 0.1);
  border-left: 3px solid #2196f3;
}

.log-item.success {
  background: rgba(76, 175, 80, 0.1);
  border-left: 3px solid #4caf50;
}

.log-item.warning {
  background: rgba(245, 158, 11, 0.1);
  border-left: 3px solid #f59e0b;
}

.log-item.error {
  background: rgba(244, 67, 54, 0.1);
  border-left: 3px solid #f44336;
}

.log-time {
  color: rgba(255, 255, 255, 0.5);
  min-width: 80px;
}

.log-message {
  color: rgba(255, 255, 255, 0.8);
}

.empty-logs {
  text-align: center;
  color: rgba(255, 255, 255, 0.4);
  padding: 40px;
}
</style>

