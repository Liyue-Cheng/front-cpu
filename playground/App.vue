<template>
  <div class="app">
    <!-- 左侧边栏 -->
    <aside class="sidebar">
      <div class="sidebar-header">
        <h2>FrontCPU</h2>
        <p class="version">v0.1.0</p>
      </div>
      
      <nav class="sidebar-nav">
        <a
          v-for="item in navItems"
          :key="item.id"
          :class="['nav-item', { active: currentView === item.id }]"
          @click="currentView = item.id"
        >
          <component :is="item.icon" :size="20" />
          <span>{{ item.label }}</span>
        </a>
      </nav>

      <div class="sidebar-footer">
        <p>Playground Environment</p>
      </div>
    </aside>

    <!-- 主内容区 -->
    <main class="main-content">
      <component :is="currentViewComponent" />
    </main>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { Activity, BookOpen, Cpu, GitBranch, Search, Tags, Zap } from "lucide-vue-next";
import PipelineDebug from "./views/PipelineDebug.vue";
import SchedulingStrategyTest from "./views/SchedulingStrategyTest.vue";
import SearchDemo from "./views/SearchDemo.vue";
import TagsAndCancelDemo from "./views/TagsAndCancelDemo.vue";
import ReadWriteLockDemo from "./views/ReadWriteLockDemo.vue";
import LoadingStateDemo from "./views/LoadingStateDemo.vue";
import InterruptDemo from "./views/InterruptDemo.vue";

// 导航项
const navItems = [
  {
    id: "pipeline",
    label: "Pipeline",
    icon: Cpu,
    component: PipelineDebug,
  },
  {
    id: "scheduling",
    label: "Scheduling Strategy",
    icon: GitBranch,
    component: SchedulingStrategyTest,
  },
  {
    id: "search",
    label: "Search Demo",
    icon: Search,
    component: SearchDemo,
  },
  {
    id: "tags",
    label: "Tags & Cancel",
    icon: Tags,
    component: TagsAndCancelDemo,
  },
  {
    id: "read-write",
    label: "Read/Write Lock",
    icon: BookOpen,
    component: ReadWriteLockDemo,
  },
  {
    id: "loading-state",
    label: "No isLoading/isError",
    icon: Activity,
    component: LoadingStateDemo,
  },
  {
    id: "interrupt",
    label: "Interrupt System",
    icon: Zap,
    component: InterruptDemo,
  },
];

const currentView = ref("pipeline");

const currentViewComponent = computed(() => {
  const item = navItems.find((item) => item.id === currentView.value);
  return item?.component || PipelineDebug;
});
</script>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

#app {
  height: 100vh;
  overflow: hidden;
}
</style>

<style scoped>
.app {
  display: flex;
  height: 100vh;
  background: linear-gradient(135deg, #1e1e2e 0%, #2a2a3e 100%);
}

/* 左侧边栏 */
.sidebar {
  width: 260px;
  background: rgba(0, 0, 0, 0.3);
  border-right: 1px solid rgba(255, 255, 255, 0.1);
  display: flex;
  flex-direction: column;
  backdrop-filter: blur(10px);
}

.sidebar-header {
  padding: 32px 24px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.sidebar-header h2 {
  font-size: 20px;
  font-weight: 700;
  color: #fff;
  margin-bottom: 4px;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

.version {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.4);
  font-family: 'Monaco', 'Consolas', monospace;
}

.sidebar-nav {
  flex: 1;
  padding: 16px 12px;
  overflow-y: auto;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  margin-bottom: 4px;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.7);
  cursor: pointer;
  transition: all 0.2s;
  text-decoration: none;
  font-size: 14px;
  font-weight: 500;
}

.nav-item:hover {
  background: rgba(255, 255, 255, 0.05);
  color: #fff;
}

.nav-item.active {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: #fff;
  box-shadow: 0 4px 12px rgba(102, 126, 234, 0.3);
}

.sidebar-footer {
  padding: 20px 24px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  text-align: center;
}

.sidebar-footer p {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.3);
  text-transform: uppercase;
  letter-spacing: 1px;
}

/* 主内容区 */
.main-content {
  flex: 1;
  overflow: hidden;
}

/* 滚动条样式 */
.sidebar-nav::-webkit-scrollbar {
  width: 6px;
}

.sidebar-nav::-webkit-scrollbar-track {
  background: transparent;
}

.sidebar-nav::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.1);
  border-radius: 3px;
}

.sidebar-nav::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.2);
}
</style>
























