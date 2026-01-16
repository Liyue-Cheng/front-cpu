<template>
  <div class="tags-demo">
    <div class="page-header">
      <h1>🏷️ 标签与批量取消演示</h1>
      <p class="subtitle">演示指令标签系统和 flush() 批量取消功能</p>
    </div>

    <!-- 功能介绍 -->
    <div class="info-cards">
      <div class="info-card">
        <h3>🏷️ 指令标签</h3>
        <p>每个指令可以携带多个标签，用于分类和批量管理</p>
        <ul>
          <li>✅ 支持多标签：<code>["upload", "batch-001"]</code></li>
          <li>✅ 灵活分组：按业务、用户、会话等维度</li>
          <li>✅ 动态管理：运行时查询和统计</li>
        </ul>
      </div>

      <div class="info-card">
        <h3>🚫 批量取消 (flush)</h3>
        <p>根据标签批量取消指令，支持真实网络请求终止</p>
        <ul>
          <li>✅ 立即取消：pending 和 active 指令</li>
          <li>✅ 网络终止：调用 AbortController.abort()</li>
          <li>✅ 资源释放：清理调度器状态</li>
        </ul>
      </div>
    </div>

    <!-- 控制面板 -->
    <div class="control-panel">
      <div class="panel-section">
        <h3>📤 发送指令</h3>
        <div class="send-controls">
          <button @click="sendUploadBatch" class="action-btn upload">
            <Upload :size="16" />
            发送上传批次 (5个文件)
          </button>
          <button @click="sendSearchRequests" class="action-btn search">
            <Search :size="16" />
            发送搜索请求 (3个查询)
          </button>
          <button @click="sendAnalytics" class="action-btn analytics">
            <BarChart :size="16" />
            发送埋点数据 (持续)
          </button>
        </div>
      </div>

      <div class="panel-section">
        <h3>🚫 批量取消</h3>
        <div class="cancel-controls">
          <button @click="cancelByTag('upload')" class="cancel-btn" :disabled="!hasTag('upload')">
            取消上传 ({{ getTagCount('upload') }})
          </button>
          <button @click="cancelByTag('search')" class="cancel-btn" :disabled="!hasTag('search')">
            取消搜索 ({{ getTagCount('search') }})
          </button>
          <button @click="cancelByTag('analytics')" class="cancel-btn" :disabled="!hasTag('analytics')">
            取消埋点 ({{ getTagCount('analytics') }})
          </button>
          <button @click="cancelAll" class="cancel-btn danger">
            取消全部 ({{ totalActiveInstructions }})
          </button>
        </div>
      </div>
    </div>

    <!-- 状态面板 -->
    <div class="status-panel">
      <div class="status-section">
        <h3>📊 标签统计</h3>
        <div class="tag-stats">
          <div v-for="(count, tag) in tagStats" :key="tag" class="tag-stat">
            <span class="tag-name">{{ tag }}</span>
            <span class="tag-count">{{ count }}</span>
          </div>
          <div v-if="Object.keys(tagStats).length === 0" class="empty-stats">
            暂无活跃指令
          </div>
        </div>
      </div>

      <div class="status-section">
        <h3>🎯 流水线状态</h3>
        <div class="pipeline-stats">
          <div class="stat-item">
            <span class="label">待处理:</span>
            <span class="value">{{ status.schPendingSize }}</span>
          </div>
          <div class="stat-item">
            <span class="label">执行中:</span>
            <span class="value">{{ status.schActiveSize }}</span>
          </div>
          <div class="stat-item">
            <span class="label">已完成:</span>
            <span class="value success">{{ status.totalCompleted }}</span>
          </div>
          <div class="stat-item">
            <span class="label">已取消:</span>
            <span class="value cancelled">{{ status.totalCancelled }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 指令列表 -->
    <div class="instructions-panel">
      <div class="panel-header">
        <h3>📋 活跃指令列表</h3>
        <div class="view-controls">
          <button 
            @click="viewMode = 'all'" 
            :class="{ active: viewMode === 'all' }"
            class="view-btn"
          >
            全部 ({{ allInstructions.length }})
          </button>
          <button 
            @click="viewMode = 'upload'" 
            :class="{ active: viewMode === 'upload' }"
            class="view-btn"
          >
            上传 ({{ getInstructionsByTag('upload').length }})
          </button>
          <button 
            @click="viewMode = 'search'" 
            :class="{ active: viewMode === 'search' }"
            class="view-btn"
          >
            搜索 ({{ getInstructionsByTag('search').length }})
          </button>
        </div>
      </div>

      <div class="instructions-list">
        <div 
          v-for="instruction in filteredInstructions" 
          :key="instruction.id"
          class="instruction-item"
          :class="{ cancelled: instruction.cancelled }"
        >
          <div class="instruction-info">
            <div class="instruction-header">
              <span class="instruction-type">{{ instruction.type }}</span>
              <span class="instruction-status" :class="instruction.status">
                {{ getStatusText(instruction.status) }}
              </span>
            </div>
            <div class="instruction-tags">
              <span 
                v-for="tag in instruction.tags" 
                :key="tag"
                class="tag"
                :class="tag"
              >
                {{ tag }}
              </span>
            </div>
            <div class="instruction-meta">
              <span class="instruction-id">{{ instruction.id }}</span>
              <span class="instruction-time">
                {{ formatTime(instruction.timestamps.IF) }}
              </span>
            </div>
          </div>
          <button 
            @click="cancelSingle(instruction)"
            class="cancel-single-btn"
            :disabled="instruction.cancelled"
          >
            <X :size="14" />
          </button>
        </div>

        <div v-if="filteredInstructions.length === 0" class="empty-instructions">
          <p>暂无{{ viewMode === 'all' ? '' : viewMode }}指令</p>
        </div>
      </div>
    </div>

    <!-- 操作日志 -->
    <div class="logs-panel">
      <div class="panel-header">
        <h3>📝 操作日志</h3>
        <button @click="logs = []" class="clear-btn">清空</button>
      </div>
      <div class="logs-list">
        <div 
          v-for="log in logs" 
          :key="log.id"
          class="log-item"
          :class="log.type"
        >
          <span class="log-time">{{ log.time }}</span>
          <span class="log-message">{{ log.message }}</span>
        </div>
        <div v-if="logs.length === 0" class="empty-logs">
          暂无操作日志
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { Upload, Search, BarChart, X } from "lucide-vue-next";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  type PipelineStatus,
  type QueuedInstruction,
  cancelInstruction,
} from "../../src/debug";
import { TagsAndCancelDemoISA } from "../isa/tagsAndCancelDemo";

// 初始化
const correlationIdGenerator = {
  generate: () => `corr-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
};

setCorrelationIdGenerator(correlationIdGenerator);

registerISA(TagsAndCancelDemoISA);

const pipeline = new Pipeline({
  tickInterval: 16,
  maxConcurrency: 10,
});

// 状态
const status = ref<PipelineStatus>({
  ifBufferSize: 0,
  schPendingSize: 0,
  schActiveSize: 0,
  totalCompleted: 0,
  totalFailed: 0,
  totalCancelled: 0,
});

const tagStats = ref<Record<string, number>>({});
const allInstructions = ref<QueuedInstruction[]>([]);
const viewMode = ref<'all' | 'upload' | 'search'>('all');
const logs = ref<Array<{ id: string; time: string; message: string; type: string }>>([]);

// 计算属性
const totalActiveInstructions = computed(() => {
  return status.value.schPendingSize + status.value.schActiveSize;
});

const filteredInstructions = computed(() => {
  if (viewMode.value === 'all') {
    return allInstructions.value;
  }
  return allInstructions.value.filter(instruction => 
    instruction.tags?.includes(viewMode.value)
  );
});

// 方法
function hasTag(tag: string): boolean {
  return tagStats.value[tag] > 0;
}

function getTagCount(tag: string): number {
  return tagStats.value[tag] || 0;
}

function getInstructionsByTag(tag: string): QueuedInstruction[] {
  return allInstructions.value.filter(instruction => 
    instruction.tags?.includes(tag)
  );
}

function getStatusText(status: string): string {
  const statusMap: Record<string, string> = {
    pending: '待处理',
    issued: '已发射',
    executing: '执行中',
    responded: '已响应',
    committed: '已提交',
    failed: '失败',
    cancelled: '已取消',
  };
  return statusMap[status] || status;
}

function formatTime(timestamp?: number): string {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleTimeString();
}

function addLog(message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') {
  logs.value.unshift({
    id: `log-${Date.now()}-${Math.random()}`,
    time: new Date().toLocaleTimeString(),
    message,
    type,
  });

  // 限制日志数量
  if (logs.value.length > 50) {
    logs.value = logs.value.slice(0, 50);
  }
}

// 发送指令
async function sendUploadBatch() {
  const batchId = `batch-${Date.now()}`;
  const files = [
    { filename: 'document.pdf', size: 1024 * 1024 * 2 },
    { filename: 'image.jpg', size: 1024 * 512 },
    { filename: 'video.mp4', size: 1024 * 1024 * 10 },
    { filename: 'data.xlsx', size: 1024 * 256 },
    { filename: 'archive.zip', size: 1024 * 1024 * 5 },
  ];

  addLog(`开始上传批次 ${batchId}，共 ${files.length} 个文件`, 'info');

  for (const file of files) {
    pipeline.dispatch("upload.file", file, 'user', {
      tags: ['upload', batchId, 'user-action']
    }).catch(error => {
      if (error.message.includes('aborted') || error.message.includes('cancelled')) {
        addLog(`文件 ${file.filename} 上传被取消`, 'warning');
      } else {
        addLog(`文件 ${file.filename} 上传失败: ${error.message}`, 'error');
      }
    });
  }
}

async function sendSearchRequests() {
  const queries = ['Vue.js', 'React', 'TypeScript'];
  
  addLog(`发送 ${queries.length} 个搜索请求`, 'info');

  for (const query of queries) {
    pipeline.dispatch("search.query", { query }, 'user', {
      tags: ['search', 'user-action']
    }).catch(error => {
      if (error.message.includes('aborted') || error.message.includes('cancelled')) {
        addLog(`搜索 "${query}" 被取消`, 'warning');
      } else {
        addLog(`搜索 "${query}" 失败: ${error.message}`, 'error');
      }
    });
  }
}

let analyticsInterval: number | null = null;

function sendAnalytics() {
  if (analyticsInterval) {
    clearInterval(analyticsInterval);
    analyticsInterval = null;
    addLog('停止发送埋点数据', 'info');
    return;
  }

  addLog('开始持续发送埋点数据', 'info');
  
  analyticsInterval = window.setInterval(() => {
    const events = ['page_view', 'click', 'scroll', 'hover'];
    const event = events[Math.floor(Math.random() * events.length)];
    
    pipeline.dispatch("analytics.track", {
      event,
      data: { timestamp: Date.now(), page: '/demo' }
    }, 'system', {
      tags: ['analytics', 'background', 'auto']
    }).catch(error => {
      if (!error.message.includes('aborted') && !error.message.includes('cancelled')) {
        console.warn('埋点上报失败:', error);
      }
    });
  }, 1500);
}

// 取消指令
function cancelByTag(tag: string) {
  const count = pipeline.flush(tag);
  addLog(`取消了 ${count} 个带有标签 "${tag}" 的指令`, 'warning');
}

function cancelAll() {
  const allTags = Object.keys(tagStats.value);
  if (allTags.length === 0) return;
  
  const count = pipeline.flush(allTags);
  addLog(`取消了全部 ${count} 个指令`, 'warning');
}

function cancelSingle(instruction: QueuedInstruction) {
  // 直接调用取消函数
  if (!instruction.cancelled) {
    cancelInstruction(instruction, 'Manual cancellation', 'SCH');
    addLog(`取消了指令 ${instruction.type}`, 'warning');
  }
}

// 更新状态
function updateStatus() {
  status.value = pipeline.getStatus();
  tagStats.value = pipeline.getTagStats();
  allInstructions.value = pipeline.getInstructionsByTags(Object.keys(tagStats.value));
}

let statusInterval: number | null = null;

onMounted(() => {
  pipeline.start();
  
  // 定期更新状态
  statusInterval = window.setInterval(updateStatus, 100);
  
  addLog('标签演示页面已加载', 'success');
});

onUnmounted(() => {
  if (statusInterval) {
    clearInterval(statusInterval);
  }
  if (analyticsInterval) {
    clearInterval(analyticsInterval);
  }
});
</script>

<style scoped>
.tags-demo {
  padding: 32px;
  height: 100%;
  overflow-y: auto;
}

.page-header {
  margin-bottom: 32px;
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

/* 信息卡片 */
.info-cards {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  margin-bottom: 32px;
}

.info-card {
  padding: 24px;
  background: linear-gradient(135deg, rgba(102, 126, 234, 0.1) 0%, rgba(118, 75, 162, 0.1) 100%);
  border: 1px solid rgba(102, 126, 234, 0.3);
  border-radius: 12px;
}

.info-card h3 {
  font-size: 18px;
  font-weight: 600;
  color: #fff;
  margin-bottom: 12px;
}

.info-card p {
  color: rgba(255, 255, 255, 0.8);
  margin-bottom: 16px;
}

.info-card ul {
  list-style: none;
  padding: 0;
}

.info-card li {
  color: rgba(255, 255, 255, 0.7);
  margin-bottom: 8px;
  font-size: 14px;
}

.info-card code {
  background: rgba(255, 255, 255, 0.1);
  padding: 2px 6px;
  border-radius: 4px;
  font-family: 'Monaco', 'Consolas', monospace;
  font-size: 12px;
}

/* 控制面板 */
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

.send-controls, .cancel-controls {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.action-btn, .cancel-btn {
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

.action-btn.upload {
  background: linear-gradient(135deg, #4CAF50, #45a049);
  color: white;
}

.action-btn.search {
  background: linear-gradient(135deg, #2196F3, #1976D2);
  color: white;
}

.action-btn.analytics {
  background: linear-gradient(135deg, #FF9800, #F57C00);
  color: white;
}

.cancel-btn {
  background: rgba(244, 67, 54, 0.1);
  color: #f44336;
  border: 1px solid rgba(244, 67, 54, 0.3);
}

.cancel-btn.danger {
  background: linear-gradient(135deg, #f44336, #d32f2f);
  color: white;
}

.cancel-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.action-btn:hover, .cancel-btn:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
}

/* 状态面板 */
.status-panel {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  margin-bottom: 32px;
}

.status-section {
  padding: 24px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.status-section h3 {
  font-size: 16px;
  font-weight: 600;
  color: #fff;
  margin-bottom: 16px;
}

.tag-stats, .pipeline-stats {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tag-stat, .stat-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 6px;
}

.tag-name, .label {
  color: rgba(255, 255, 255, 0.7);
  font-size: 14px;
}

.tag-count, .value {
  color: #fff;
  font-weight: 600;
}

.value.success {
  color: #4caf50;
}

.value.cancelled {
  color: #f59e0b;
}

.empty-stats {
  text-align: center;
  color: rgba(255, 255, 255, 0.4);
  padding: 20px;
}

/* 指令面板 */
.instructions-panel {
  background: rgba(255, 255, 255, 0.03);
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  margin-bottom: 32px;
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 24px 24px 0;
  margin-bottom: 16px;
}

.panel-header h3 {
  font-size: 16px;
  font-weight: 600;
  color: #fff;
}

.view-controls {
  display: flex;
  gap: 8px;
}

.view-btn {
  padding: 6px 12px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;
}

.view-btn.active {
  background: rgba(102, 126, 234, 0.2);
  border-color: #667eea;
  color: #667eea;
}

.instructions-list {
  max-height: 400px;
  overflow-y: auto;
  padding: 0 24px 24px;
}

.instruction-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 8px;
  margin-bottom: 8px;
  transition: all 0.2s;
}

.instruction-item.cancelled {
  opacity: 0.6;
  background: rgba(245, 158, 11, 0.1);
}

.instruction-info {
  flex: 1;
}

.instruction-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.instruction-type {
  color: #fff;
  font-weight: 500;
  font-size: 14px;
}

.instruction-status {
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  text-transform: uppercase;
}

.instruction-status.pending {
  background: rgba(156, 163, 175, 0.2);
  color: #9ca3af;
}

.instruction-status.executing {
  background: rgba(59, 130, 246, 0.2);
  color: #3b82f6;
}

.instruction-status.cancelled {
  background: rgba(245, 158, 11, 0.2);
  color: #f59e0b;
}

.instruction-tags {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}

.tag {
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 500;
  text-transform: uppercase;
}

.tag.upload {
  background: rgba(76, 175, 80, 0.2);
  color: #4caf50;
}

.tag.search {
  background: rgba(33, 150, 243, 0.2);
  color: #2196f3;
}

.tag.analytics {
  background: rgba(255, 152, 0, 0.2);
  color: #ff9800;
}

.tag.user-action {
  background: rgba(156, 39, 176, 0.2);
  color: #9c27b0;
}

.tag.background, .tag.auto {
  background: rgba(96, 125, 139, 0.2);
  color: #607d8b;
}

.instruction-meta {
  display: flex;
  gap: 16px;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.5);
}

.cancel-single-btn {
  padding: 6px;
  background: rgba(244, 67, 54, 0.1);
  border: 1px solid rgba(244, 67, 54, 0.3);
  border-radius: 4px;
  color: #f44336;
  cursor: pointer;
  transition: all 0.2s;
}

.cancel-single-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.cancel-single-btn:hover:not(:disabled) {
  background: rgba(244, 67, 54, 0.2);
}

.empty-instructions {
  text-align: center;
  color: rgba(255, 255, 255, 0.4);
  padding: 40px;
}

/* 日志面板 */
.logs-panel {
  background: rgba(255, 255, 255, 0.03);
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.logs-panel .panel-header {
  padding: 24px 24px 0;
  margin-bottom: 16px;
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
  max-height: 300px;
  overflow-y: auto;
  padding: 0 24px 24px;
}

.log-item {
  display: flex;
  gap: 12px;
  padding: 8px 12px;
  border-radius: 6px;
  margin-bottom: 4px;
  font-family: 'Monaco', 'Consolas', monospace;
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

/* 滚动条 */
.instructions-list::-webkit-scrollbar,
.logs-list::-webkit-scrollbar {
  width: 6px;
}

.instructions-list::-webkit-scrollbar-track,
.logs-list::-webkit-scrollbar-track {
  background: rgba(255, 255, 255, 0.05);
  border-radius: 3px;
}

.instructions-list::-webkit-scrollbar-thumb,
.logs-list::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.2);
  border-radius: 3px;
}

.instructions-list::-webkit-scrollbar-thumb:hover,
.logs-list::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.3);
}
</style>
