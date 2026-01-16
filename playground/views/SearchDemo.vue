<template>
  <div class="search-demo">
    <div class="page-header">
      <h1>🔍 搜索提示演示</h1>
      <p class="subtitle">使用 switchMap 策略处理先发后至问题</p>
    </div>

    <!-- 说明卡片 -->
    <div class="info-card">
      <h3>💡 什么是"先发后至"问题？</h3>
      <p>
        当用户快速输入时，会连续发送多个搜索请求。由于网络延迟不同，
        <strong>后发送的请求可能先返回</strong>，导致显示过时的结果。
      </p>
      <p class="highlight">
        <strong>switchMap 策略</strong>：自动取消旧请求，只保留最新的搜索结果，完美解决这个问题。
      </p>
    </div>

    <!-- 搜索框 -->
    <div class="search-container">
      <div class="search-box">
        <Search :size="20" class="search-icon" />
        <input
          v-model="searchQuery"
          @input="onSearchInput"
          type="text"
          placeholder="搜索 GitHub 仓库（例如：vue, react, typescript）"
          class="search-input"
        />
        <button v-if="searchQuery" @click="clearSearch" class="clear-btn">
          <X :size="16" />
        </button>
      </div>

      <!-- 搜索状态 -->
      <div class="search-stats">
        <div class="stat">
          <span class="label">进行中:</span>
          <span class="value">{{ searchingCount }}</span>
        </div>
        <div class="stat">
          <span class="label">已取消:</span>
          <span class="value cancelled">{{ cancelledCount }}</span>
        </div>
        <div class="stat">
          <span class="label">已完成:</span>
          <span class="value success">{{ completedCount }}</span>
        </div>
      </div>
    </div>

    <!-- 搜索结果 -->
    <div class="results-container">
      <h3>搜索结果</h3>
      <div v-if="loading" class="loading-state">
        <div class="spinner"></div>
        <p>搜索中...</p>
      </div>
      <div v-else-if="results.length > 0" class="results-list">
        <a
          v-for="item in results"
          :key="item.id"
          :href="item.url"
          target="_blank"
          class="result-item"
        >
          <div class="result-icon">
            {{ item.language === 'JavaScript' ? '📜' : 
               item.language === 'TypeScript' ? '📘' : 
               item.language === 'Python' ? '🐍' : 
               item.language === 'Go' ? '🔷' : 
               item.language === 'Rust' ? '🦀' : '📦' }}
          </div>
          <div class="result-content">
            <h4>{{ item.title }}</h4>
            <p>{{ item.description }}</p>
            <div class="result-meta">
              <span v-if="item.language" class="language">{{ item.language }}</span>
              <span class="stars">⭐ {{ formatStars(item.stars) }}</span>
              <span class="delay">延迟: {{ item.delay }}ms</span>
            </div>
          </div>
        </a>
      </div>
      <div v-else-if="searchQuery" class="empty-state">
        <p>没有找到相关结果</p>
      </div>
      <div v-else class="empty-state">
        <p>开始输入以搜索...</p>
      </div>
    </div>

    <!-- 日志面板 -->
    <div class="logs-panel">
      <div class="panel-header">
        <h3>请求日志</h3>
        <button @click="logs = []" class="clear-logs-btn">清空</button>
      </div>
      <div class="logs-list">
        <div
          v-for="log in logs"
          :key="log.id"
          class="log-item"
          :class="log.status"
        >
          <span class="log-time">{{ log.time }}</span>
          <span class="log-query">{{ log.query }}</span>
          <span class="log-delay">延迟: {{ log.delay }}ms</span>
          <span class="log-status">{{ log.statusText }}</span>
        </div>
        <div v-if="logs.length === 0" class="empty-logs">
          暂无日志
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { Search, X } from "lucide-vue-next";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  registerResourceStrategies,
  type PipelineStatus,
} from "../../src/debug";
import { SearchDemoISA } from "../isa/searchDemo";

// 初始化
const correlationIdGenerator = {
  generate: () => `corr-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
};

setCorrelationIdGenerator(correlationIdGenerator);

// 配置搜索资源使用 switchMap
registerResourceStrategies([
  {
    pattern: "search:*",
    strategy: "latest",
    description: "搜索请求使用 latest，自动取消旧请求",
  },
]);

registerISA(SearchDemoISA);

const pipeline = new Pipeline({
  tickInterval: 16,
  maxConcurrency: 10,
});

// 状态
const searchQuery = ref("");
const results = ref<any[]>([]);
const loading = ref(false);
const logs = ref<any[]>([]);

// 统计
const searchingCount = ref(0);
const cancelledCount = ref(0);
const completedCount = ref(0);

const status = ref<PipelineStatus>({
  ifBufferSize: 0,
  schPendingSize: 0,
  schActiveSize: 0,
  totalCompleted: 0,
  totalFailed: 0,
  totalCancelled: 0,
});

// 防抖计时器
let searchTimer: number | null = null;

function onSearchInput() {
  // 清除之前的计时器
  if (searchTimer) {
    clearTimeout(searchTimer);
  }

  // 如果输入为空，清空结果
  if (!searchQuery.value.trim()) {
    results.value = [];
    loading.value = false;
    return;
  }

  // 300ms 防抖
  searchTimer = window.setTimeout(() => {
    performSearch();
  }, 300);
}

async function performSearch() {
  if (!searchQuery.value.trim()) return;

  const query = searchQuery.value;
  const requestId = `req-${Date.now()}`;

  loading.value = true;
  searchingCount.value++;

  // 添加日志
  addLog({
    query,
    requestId,
    delay: 0,
    status: "searching",
    statusText: "搜索中...",
  });

  try {
    const result = await pipeline.dispatch("search.query", {
      query,
      requestId,
    });

    // 成功
    results.value = result.results;
    loading.value = false;
    searchingCount.value--;
    completedCount.value++;

    // 更新日志
    updateLog(requestId, {
      status: "success",
      statusText: `✓ 完成 (${result.results.length} 条结果)`,
      delay: result.delay,
    });
  } catch (error: any) {
    searchingCount.value--;

    // 检查是否是取消
    if (error.message.includes("Cancelled") || error.message.includes("cancelled")) {
      cancelledCount.value++;
      
      // 更新日志
      updateLog(requestId, {
        status: "cancelled",
        statusText: "✗ 已取消（新搜索已发起）",
        delay: 0,
      });
    } else {
      // 真正的错误
      loading.value = false;
      
      updateLog(requestId, {
        status: "error",
        statusText: `✗ 失败: ${error.message}`,
        delay: 0,
      });
    }
  }
}

function clearSearch() {
  searchQuery.value = "";
  results.value = [];
  loading.value = false;
}

function addLog(logData: any) {
  logs.value.unshift({
    id: logData.requestId,
    time: new Date().toLocaleTimeString(),
    query: logData.query,
    delay: logData.delay,
    status: logData.status,
    statusText: logData.statusText,
  });

  // 限制日志数量
  if (logs.value.length > 20) {
    logs.value = logs.value.slice(0, 20);
  }
}

function updateLog(requestId: string, updates: any) {
  const log = logs.value.find((l) => l.id === requestId);
  if (log) {
    Object.assign(log, updates);
  }
}

function formatStars(stars: number): string {
  if (stars >= 1000) {
    return `${(stars / 1000).toFixed(1)}k`;
  }
  return stars.toString();
}

onMounted(() => {
  pipeline.start();
});
</script>

<style scoped>
.search-demo {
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

/* 说明卡片 */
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

.info-card p {
  color: rgba(255, 255, 255, 0.8);
  line-height: 1.6;
  margin-bottom: 8px;
}

.highlight {
  color: #667eea !important;
  font-weight: 500;
}

/* 搜索容器 */
.search-container {
  margin-bottom: 32px;
}

.search-box {
  position: relative;
  display: flex;
  align-items: center;
  background: rgba(255, 255, 255, 0.05);
  border: 2px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 0 16px;
  transition: border-color 0.2s;
}

.search-box:focus-within {
  border-color: #667eea;
}

.search-icon {
  color: rgba(255, 255, 255, 0.5);
  margin-right: 12px;
}

.search-input {
  flex: 1;
  padding: 16px 0;
  background: transparent;
  border: none;
  color: #fff;
  font-size: 16px;
  outline: none;
}

.search-input::placeholder {
  color: rgba(255, 255, 255, 0.3);
}

.clear-btn {
  padding: 8px;
  background: transparent;
  border: none;
  color: rgba(255, 255, 255, 0.5);
  cursor: pointer;
  display: flex;
  align-items: center;
  transition: color 0.2s;
}

.clear-btn:hover {
  color: #fff;
}

/* 搜索统计 */
.search-stats {
  display: flex;
  gap: 24px;
  margin-top: 16px;
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 8px;
}

.stat {
  display: flex;
  gap: 8px;
  align-items: center;
}

.stat .label {
  color: rgba(255, 255, 255, 0.6);
  font-size: 14px;
}

.stat .value {
  color: #fff;
  font-weight: 600;
  font-size: 16px;
}

.stat .value.cancelled {
  color: #f59e0b;
}

.stat .value.success {
  color: #4caf50;
}

/* 结果容器 */
.results-container {
  background: rgba(255, 255, 255, 0.03);
  border-radius: 12px;
  padding: 24px;
  margin-bottom: 32px;
  min-height: 300px;
}

.results-container h3 {
  font-size: 18px;
  font-weight: 600;
  color: #fff;
  margin-bottom: 20px;
}

.loading-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 20px;
}

.spinner {
  width: 40px;
  height: 40px;
  border: 3px solid rgba(255, 255, 255, 0.1);
  border-top-color: #667eea;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.loading-state p {
  color: rgba(255, 255, 255, 0.6);
  margin-top: 16px;
}

.results-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.result-item {
  display: flex;
  gap: 16px;
  padding: 16px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 8px;
  transition: all 0.2s;
  text-decoration: none;
  color: inherit;
}

.result-item:hover {
  background: rgba(255, 255, 255, 0.08);
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

.result-icon {
  font-size: 24px;
}

.result-content {
  flex: 1;
}

.result-content h4 {
  font-size: 16px;
  font-weight: 600;
  color: #fff;
  margin-bottom: 4px;
}

.result-content p {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.7);
  margin-bottom: 8px;
}

.result-meta {
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
  margin-top: 8px;
}

.result-meta .language {
  background: rgba(102, 126, 234, 0.2);
  padding: 2px 8px;
  border-radius: 4px;
  color: #667eea;
}

.result-meta .stars {
  color: #fbbf24;
}

.result-meta .delay {
  color: rgba(255, 255, 255, 0.5);
}

.empty-state {
  text-align: center;
  padding: 60px 20px;
  color: rgba(255, 255, 255, 0.4);
}

/* 日志面板 */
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

.clear-logs-btn {
  padding: 6px 12px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;
}

.clear-logs-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}

.logs-list {
  max-height: 300px;
  overflow-y: auto;
}

.log-item {
  display: grid;
  grid-template-columns: 90px 1fr 120px 200px;
  gap: 12px;
  padding: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  font-family: 'Monaco', 'Consolas', monospace;
  font-size: 13px;
  align-items: center;
}

.log-item.searching {
  background: rgba(33, 150, 243, 0.05);
  border-left: 3px solid #2196f3;
}

.log-item.success {
  background: rgba(76, 175, 80, 0.05);
  border-left: 3px solid #4caf50;
}

.log-item.cancelled {
  background: rgba(245, 158, 11, 0.05);
  border-left: 3px solid #f59e0b;
}

.log-item.error {
  background: rgba(244, 67, 54, 0.05);
  border-left: 3px solid #f44336;
}

.log-time {
  color: rgba(255, 255, 255, 0.5);
  font-size: 12px;
}

.log-query {
  color: #fff;
  font-weight: 500;
}

.log-delay {
  color: rgba(255, 255, 255, 0.6);
  font-size: 12px;
}

.log-status {
  color: rgba(255, 255, 255, 0.8);
  font-size: 12px;
}

.empty-logs {
  text-align: center;
  padding: 40px 20px;
  color: rgba(255, 255, 255, 0.3);
}

/* 滚动条 */
.logs-list::-webkit-scrollbar {
  width: 6px;
}

.logs-list::-webkit-scrollbar-track {
  background: rgba(255, 255, 255, 0.05);
  border-radius: 3px;
}

.logs-list::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.2);
  border-radius: 3px;
}

.logs-list::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.3);
}
</style>

