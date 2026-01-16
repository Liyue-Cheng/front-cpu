<template>
  <div class="strategy-test">
    <div class="page-header">
      <h1>📋 调度策略测试</h1>
      <p class="subtitle">测试 mergeMap、concatMap、switchMap 三种资源调度策略</p>
    </div>

    <!-- 策略说明卡片 -->
    <div class="strategy-cards">
      <div class="strategy-card mergemap">
        <div class="card-header">
          <h3>🔀 out-of-order</h3>
          <span class="badge">乱序执行</span>
        </div>
        <p>允许相同资源的多个指令同时执行，不阻塞</p>
        <ul>
          <li>✅ 适合：读取操作、查询接口</li>
          <li>⚡ 特点：最大并发性能</li>
        </ul>
      </div>

      <div class="strategy-card concatmap">
        <div class="card-header">
          <h3>📝 serial</h3>
          <span class="badge">串行执行</span>
        </div>
        <p>相同资源的指令排队执行，保证顺序</p>
        <ul>
          <li>✅ 适合：写入操作、修改接口</li>
          <li>🔒 特点：保证执行顺序</li>
        </ul>
      </div>

      <div class="strategy-card switchmap">
        <div class="card-header">
          <h3>🔄 latest</h3>
          <span class="badge">保留最新</span>
        </div>
        <p>新指令到来时取消旧指令，只保留最新的</p>
        <ul>
          <li>✅ 适合：搜索、自动保存、实时预览</li>
          <li>⚡ 特点：避免过时响应</li>
        </ul>
      </div>
    </div>

    <!-- 测试面板 -->
    <div class="test-panels">
      <!-- out-of-order 测试 -->
      <div class="test-panel">
        <h2>🔀 out-of-order 测试</h2>
        <p class="description">快速连续发送3个请求到同一资源，观察它们是否并发执行</p>
        <button @click="testMergeMap" :disabled="testing">
          <Zap :size="16" />
          发送 3 个并发请求
        </button>
        <div class="test-result" v-if="results.mergeMap.length > 0">
          <div v-for="(log, i) in results.mergeMap" :key="i" class="log-item">
            {{ log }}
          </div>
        </div>
      </div>

      <!-- serial 测试 -->
      <div class="test-panel">
        <h2>📝 serial 测试</h2>
        <p class="description">快速连续发送3个请求到同一资源，观察它们是否串行执行</p>
        <button @click="testConcatMap" :disabled="testing">
          <List :size="16" />
          发送 3 个串行请求
        </button>
        <div class="test-result" v-if="results.concatMap.length > 0">
          <div v-for="(log, i) in results.concatMap" :key="i" class="log-item">
            {{ log }}
          </div>
        </div>
      </div>

      <!-- latest 测试 -->
      <div class="test-panel">
        <h2>🔄 latest 测试</h2>
        <p class="description">快速连续发送3个请求（延迟递减），观察旧请求是否被取消</p>
        <button @click="testSwitchMap" :disabled="testing">
          <RefreshCw :size="16" />
          发送 3 个 switch 请求
        </button>
        <div class="test-result" v-if="results.switchMap.length > 0">
          <div v-for="(log, i) in results.switchMap" :key="i" class="log-item" :class="{ cancelled: log.includes('取消') }">
            {{ log }}
          </div>
        </div>
      </div>
    </div>

    <!-- 资源策略配置展示 -->
    <div class="config-panel">
      <h2>⚙️ 当前资源策略配置</h2>
      <div class="config-table">
        <div class="config-row header">
          <div>资源模式</div>
          <div>策略</div>
          <div>说明</div>
        </div>
        <div class="config-row">
          <div><code>merge:*</code></div>
          <div><span class="badge mergemap">mergeMap</span></div>
          <div>并发读取测试资源</div>
        </div>
        <div class="config-row">
          <div><code>concat:*</code></div>
          <div><span class="badge concatmap">concatMap</span></div>
          <div>串行写入测试资源</div>
        </div>
        <div class="config-row">
          <div><code>switch:*</code></div>
          <div><span class="badge switchmap">switchMap</span></div>
          <div>取消旧请求测试资源</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from "vue";
import { Zap, List, RefreshCw } from "lucide-vue-next";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  registerResourceStrategies,
} from "../../src/debug";
import { SchedulingStrategyTestISA } from "../isa/schedulingStrategyTest";

// 初始化
const correlationIdGenerator = {
  generate: () =>
    `corr-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
};

setCorrelationIdGenerator(correlationIdGenerator);

// 配置资源策略
registerResourceStrategies([
  {
    pattern: "merge:*",
    strategy: "out-of-order",
    description: "并发读取测试",
  },
  {
    pattern: "concat:*",
    strategy: "serial",
    description: "串行写入测试",
  },
  {
    pattern: "switch:*",
    strategy: "latest",
    description: "取消旧请求测试",
  },
]);

registerISA(SchedulingStrategyTestISA);

const pipeline = new Pipeline({
  tickInterval: 16,
  maxConcurrency: 10,
});

// 状态
const testing = ref(false);
const results = ref({
  mergeMap: [] as string[],
  concatMap: [] as string[],
  switchMap: [] as string[],
});

// 测试函数
async function testMergeMap() {
  testing.value = true;
  results.value.mergeMap = [];
  
  results.value.mergeMap.push(`[${new Date().toLocaleTimeString()}] 开始测试 mergeMap - 发送3个请求（各延迟1秒）`);
  
  const promises = [];
  for (let i = 1; i <= 3; i++) {
    const startTime = Date.now();
    promises.push(
      pipeline.dispatch("test.merge_request", { id: i, delay: 1000 })
        .then(result => {
          const elapsed = Date.now() - startTime;
          results.value.mergeMap.push(
            `✅ 请求 ${i} 完成 - 总耗时: ${elapsed}ms (应该约1000ms，说明并发执行)`
          );
        })
        .catch(err => {
          results.value.mergeMap.push(`❌ 请求 ${i} 失败: ${err.message}`);
        })
    );
    // 快速连续发送
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  
  await Promise.all(promises);
  results.value.mergeMap.push(`✨ mergeMap 测试完成 - 所有请求应该在约1秒内同时完成`);
  testing.value = false;
}

async function testConcatMap() {
  testing.value = true;
  results.value.concatMap = [];
  
  results.value.concatMap.push(`[${new Date().toLocaleTimeString()}] 开始测试 concatMap - 发送3个请求（各延迟1秒）`);
  
  const promises = [];
  for (let i = 1; i <= 3; i++) {
    const startTime = Date.now();
    promises.push(
      pipeline.dispatch("test.concat_request", { id: i, delay: 1000 })
        .then(result => {
          const elapsed = Date.now() - startTime;
          results.value.concatMap.push(
            `✅ 请求 ${i} 完成 - 总耗时: ${elapsed}ms (应该约${i * 1000}ms，说明串行执行)`
          );
        })
        .catch(err => {
          results.value.concatMap.push(`❌ 请求 ${i} 失败: ${err.message}`);
        })
    );
    // 快速连续发送
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  
  await Promise.all(promises);
  results.value.concatMap.push(`✨ concatMap 测试完成 - 请求应该按顺序完成，总共约3秒`);
  testing.value = false;
}

async function testSwitchMap() {
  testing.value = true;
  results.value.switchMap = [];
  
  results.value.switchMap.push(`[${new Date().toLocaleTimeString()}] 开始测试 switchMap - 发送3个请求（延迟递减：3s, 2s, 1s）`);
  
  const promises = [];
  const delays = [3000, 2000, 1000]; // 延迟递减，后发的先完成
  
  for (let i = 1; i <= 3; i++) {
    const delay = delays[i - 1];
    const startTime = Date.now();
    promises.push(
      pipeline.dispatch("test.switch_request", { id: i, delay })
        .then(result => {
          const elapsed = Date.now() - startTime;
          results.value.switchMap.push(
            `✅ 请求 ${i} (延迟${delay}ms) 完成 - 总耗时: ${elapsed}ms`
          );
        })
        .catch(err => {
          if (err.message.includes('Cancelled') || err.message.includes('cancelled')) {
            results.value.switchMap.push(`🚫 请求 ${i} (延迟${delay}ms) 被取消 - ${err.message}`);
          } else {
            results.value.switchMap.push(`❌ 请求 ${i} 失败: ${err.message}`);
          }
        })
    );
    // 快速连续发送
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  
  await Promise.allSettled(promises);
  results.value.switchMap.push(`✨ switchMap 测试完成 - 只有最后一个请求（请求3）应该成功，前面的应该被取消`);
  testing.value = false;
}

onMounted(() => {
  pipeline.start();
});
</script>

<style scoped>
.strategy-test {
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

/* 策略卡片 */
.strategy-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 20px;
  margin-bottom: 32px;
}

.strategy-card {
  padding: 24px;
  border-radius: 16px;
  border: 2px solid;
  background: rgba(255, 255, 255, 0.03);
}

.strategy-card.mergemap {
  border-color: #4facfe;
  background: linear-gradient(135deg, rgba(79, 172, 254, 0.1) 0%, rgba(0, 242, 254, 0.1) 100%);
}

.strategy-card.concatmap {
  border-color: #f093fb;
  background: linear-gradient(135deg, rgba(240, 147, 251, 0.1) 0%, rgba(245, 87, 108, 0.1) 100%);
}

.strategy-card.switchmap {
  border-color: #43e97b;
  background: linear-gradient(135deg, rgba(67, 233, 123, 0.1) 0%, rgba(56, 249, 215, 0.1) 100%);
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.card-header h3 {
  font-size: 20px;
  font-weight: 600;
  color: #fff;
}

.badge {
  padding: 4px 12px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
}

.badge.mergemap {
  background: #4facfe;
  color: #fff;
}

.badge.concatmap {
  background: #f093fb;
  color: #fff;
}

.badge.switchmap {
  background: #43e97b;
  color: #fff;
}

.strategy-card p {
  color: rgba(255, 255, 255, 0.8);
  margin-bottom: 16px;
  line-height: 1.6;
}

.strategy-card ul {
  list-style: none;
  padding: 0;
}

.strategy-card li {
  color: rgba(255, 255, 255, 0.7);
  font-size: 14px;
  margin-bottom: 8px;
  padding-left: 8px;
}

/* 测试面板 */
.test-panels {
  display: grid;
  gap: 24px;
  margin-bottom: 32px;
}

.test-panel {
  padding: 24px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.test-panel h2 {
  font-size: 20px;
  font-weight: 600;
  color: #fff;
  margin-bottom: 12px;
}

.description {
  color: rgba(255, 255, 255, 0.6);
  font-size: 14px;
  margin-bottom: 16px;
}

button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 12px 24px;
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

button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.test-result {
  margin-top: 20px;
  padding: 16px;
  background: rgba(0, 0, 0, 0.3);
  border-radius: 8px;
  font-family: 'Monaco', 'Consolas', monospace;
  font-size: 13px;
}

.log-item {
  padding: 8px;
  border-left: 3px solid #4caf50;
  margin-bottom: 8px;
  color: rgba(255, 255, 255, 0.9);
  line-height: 1.6;
}

.log-item.cancelled {
  border-left-color: #ff9800;
  color: rgba(255, 152, 0, 0.9);
}

/* 配置面板 */
.config-panel {
  padding: 24px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.config-panel h2 {
  font-size: 20px;
  font-weight: 600;
  color: #fff;
  margin-bottom: 20px;
}

.config-table {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.config-row {
  display: grid;
  grid-template-columns: 200px 150px 1fr;
  gap: 16px;
  padding: 16px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 8px;
  align-items: center;
}

.config-row.header {
  background: rgba(255, 255, 255, 0.1);
  font-weight: 600;
  font-size: 12px;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.7);
}

.config-row code {
  padding: 4px 8px;
  background: rgba(0, 0, 0, 0.3);
  border-radius: 4px;
  font-family: 'Monaco', 'Consolas', monospace;
  font-size: 13px;
  color: #4caf50;
}

.config-row div {
  color: rgba(255, 255, 255, 0.9);
}
</style>

