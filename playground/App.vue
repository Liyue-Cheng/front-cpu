<template>
  <div class="playground">
    <header class="header">
      <h1>🚀 CPU Pipeline Playground</h1>
      <p>Interactive testing and visualization environment</p>
    </header>

    <div class="container">
      <!-- Control Panel -->
      <div class="panel control-panel">
        <h2>Control Panel</h2>
        <div class="controls">
          <button @click="startPipeline" :disabled="isRunning">▶️ Start</button>
          <button @click="stopPipeline" :disabled="!isRunning">⏸️ Stop</button>
          <button @click="resetPipeline">🔄 Reset</button>
        </div>
        <div class="status" :class="{ running: isRunning }">
          Status: <strong>{{ isRunning ? 'Running' : 'Stopped' }}</strong>
        </div>
      </div>

      <!-- Pipeline Status -->
      <div class="panel status-panel">
        <h2>Pipeline Status</h2>
        <div class="stats">
          <div class="stat">
            <div class="stat-label">IF Buffer</div>
            <div class="stat-value">{{ status.ifBufferSize }}</div>
          </div>
          <div class="stat">
            <div class="stat-label">SCH Pending</div>
            <div class="stat-value">{{ status.schPendingSize }}</div>
          </div>
          <div class="stat">
            <div class="stat-label">SCH Active</div>
            <div class="stat-value">{{ status.schActiveSize }}</div>
          </div>
          <div class="stat success">
            <div class="stat-label">Completed</div>
            <div class="stat-value">{{ status.totalCompleted }}</div>
          </div>
          <div class="stat error">
            <div class="stat-label">Failed</div>
            <div class="stat-value">{{ status.totalFailed }}</div>
          </div>
        </div>
      </div>

      <!-- Quick Test Panel -->
      <div class="panel test-panel">
        <h2>Quick Tests</h2>
        <div class="test-buttons">
          <button @click="testQuickSuccess">✅ Quick Success</button>
          <button @click="testDelay">⏱️ Delayed (2s)</button>
          <button @click="testFail">❌ Test Failure</button>
          <button @click="testConflict">🔒 Resource Conflict</button>
          <button @click="testBatch">📦 Batch (10x)</button>
        </div>
      </div>

      <!-- Logs Panel -->
      <div class="panel logs-panel">
        <h2>Execution Logs</h2>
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
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from 'vue'
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  type PipelineStatus,
} from '../src'

// Simple correlation ID generator
const correlationIdGenerator = {
  generate: () => `corr-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
}

// Simple example ISA
const ExampleISA = {
  'test.quick_success': {
    meta: {
      description: 'Quick success test',
      category: 'debug' as const,
      resourceIdentifier: (payload: any) => [`quick:${payload.id || 'default'}`],
      priority: 5,
    },
    execute: async (payload: any) => {
      return { success: true, data: payload }
    },
  },
  'test.delayed': {
    meta: {
      description: 'Delayed test',
      category: 'debug' as const,
      resourceIdentifier: (payload: any) => [`delayed:${payload.id || 'default'}`],
      priority: 5,
    },
    execute: async (payload: any) => {
      await new Promise((resolve) => setTimeout(resolve, payload.delay || 2000))
      return { success: true, delayed: payload.delay }
    },
  },
  'test.fail': {
    meta: {
      description: 'Fail test',
      category: 'debug' as const,
      resourceIdentifier: () => ['fail:test'],
      priority: 5,
    },
    execute: async () => {
      throw new Error('Test failure')
    },
  },
  'test.conflict': {
    meta: {
      description: 'Resource conflict test',
      category: 'debug' as const,
      resourceIdentifier: () => ['shared:resource'],
      priority: 5,
    },
    execute: async (payload: any) => {
      await new Promise((resolve) => setTimeout(resolve, payload.delay || 1000))
      return { success: true, resource: 'shared' }
    },
  },
}

// Initialize pipeline
setCorrelationIdGenerator(correlationIdGenerator)
registerISA(ExampleISA)

const pipeline = new Pipeline({
  tickInterval: 16,
  maxConcurrency: 10,
})

// State
const isRunning = ref(false)
const status = ref<PipelineStatus>({
  ifBufferSize: 0,
  schPendingSize: 0,
  schActiveSize: 0,
  totalCompleted: 0,
  totalFailed: 0,
})

interface LogEntry {
  id: string
  time: string
  message: string
  type: 'success' | 'error' | 'info'
}

const logs = ref<LogEntry[]>([])

// Methods
function startPipeline() {
  pipeline.start()
  isRunning.value = true
  addLog('Pipeline started', 'info')
}

function stopPipeline() {
  pipeline.stop()
  isRunning.value = false
  addLog('Pipeline stopped', 'info')
}

function resetPipeline() {
  pipeline.reset()
  isRunning.value = false
  logs.value = []
  addLog('Pipeline reset', 'info')
}

function addLog(message: string, type: 'success' | 'error' | 'info' = 'info') {
  const now = new Date()
  logs.value.unshift({
    id: `log-${Date.now()}-${Math.random()}`,
    time: now.toLocaleTimeString(),
    message,
    type,
  })
  if (logs.value.length > 100) {
    logs.value = logs.value.slice(0, 100)
  }
}

async function testQuickSuccess() {
  try {
    addLog('Dispatching quick success test...', 'info')
    await pipeline.dispatch('test.quick_success', { id: Date.now() })
    addLog('Quick success test completed', 'success')
  } catch (error) {
    addLog(`Test failed: ${error}`, 'error')
  }
}

async function testDelay() {
  try {
    addLog('Dispatching delayed test (2s)...', 'info')
    await pipeline.dispatch('test.delayed', { delay: 2000, id: Date.now() })
    addLog('Delayed test completed', 'success')
  } catch (error) {
    addLog(`Test failed: ${error}`, 'error')
  }
}

async function testFail() {
  try {
    addLog('Dispatching fail test...', 'info')
    await pipeline.dispatch('test.fail', {})
  } catch (error) {
    addLog(`Test failed (expected): ${error}`, 'error')
  }
}

async function testConflict() {
  addLog('Dispatching 2x conflict tests...', 'info')
  pipeline.dispatch('test.conflict', { delay: 1000 }).then(() => {
    addLog('Conflict test 1 completed', 'success')
  })
  pipeline.dispatch('test.conflict', { delay: 500 }).then(() => {
    addLog('Conflict test 2 completed (should wait)', 'success')
  })
}

async function testBatch() {
  addLog('Dispatching 10x batch tests...', 'info')
  const promises = []
  for (let i = 0; i < 10; i++) {
    promises.push(pipeline.dispatch('test.quick_success', { id: i }))
  }
  await Promise.all(promises)
  addLog('Batch tests completed', 'success')
}

// Watch pipeline status
let unsubscribe: (() => void) | null = null

onMounted(() => {
  unsubscribe = pipeline.status.subscribe((newStatus) => {
    status.value = newStatus
  })
  // Initial status
  status.value = pipeline.status.value
})

onUnmounted(() => {
  if (unsubscribe) {
    unsubscribe()
  }
  pipeline.stop()
})
</script>

<style scoped>
.playground {
  padding: 2rem;
  max-width: 1400px;
  margin: 0 auto;
}

.header {
  text-align: center;
  margin-bottom: 2rem;
}

.header h1 {
  font-size: 2.5rem;
  margin-bottom: 0.5rem;
}

.header p {
  color: #888;
}

.container {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 1.5rem;
}

.panel {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  padding: 1.5rem;
}

.panel h2 {
  font-size: 1.25rem;
  margin-bottom: 1rem;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  padding-bottom: 0.5rem;
}

.controls {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 1rem;
}

.controls button {
  flex: 1;
}

.status {
  padding: 0.75rem;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 4px;
  text-align: center;
}

.status.running {
  background: rgba(76, 175, 80, 0.2);
  color: #4caf50;
}

.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 1rem;
}

.stat {
  background: rgba(255, 255, 255, 0.05);
  padding: 1rem;
  border-radius: 4px;
  text-align: center;
}

.stat.success {
  background: rgba(76, 175, 80, 0.1);
}

.stat.error {
  background: rgba(244, 67, 54, 0.1);
}

.stat-label {
  font-size: 0.875rem;
  color: #888;
  margin-bottom: 0.5rem;
}

.stat-value {
  font-size: 2rem;
  font-weight: bold;
}

.test-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.test-buttons button {
  flex: 1;
  min-width: 150px;
}

.logs-panel {
  grid-column: 1 / -1;
}

.logs {
  max-height: 400px;
  overflow-y: auto;
  font-family: 'Courier New', monospace;
  font-size: 0.875rem;
}

.log-entry {
  padding: 0.5rem;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  display: flex;
  gap: 1rem;
}

.log-entry.success {
  background: rgba(76, 175, 80, 0.1);
}

.log-entry.error {
  background: rgba(244, 67, 54, 0.1);
}

.log-entry.info {
  background: rgba(33, 150, 243, 0.05);
}

.log-time {
  color: #888;
  min-width: 80px;
}

.log-message {
  flex: 1;
}
</style>

