import { cancellableDelay } from "../../src/debug";

// 示例 ISA：标签与批量取消页
export const TagsAndCancelDemoISA = {
  "upload.file": {
    meta: {
      description: "文件上传",
      category: "debug" as const,
      resourceIdentifier: () => ["upload:service"],
      priority: 5,
      timeout: 10000,
    },
    execute: async (payload: { filename: string; size: number }, context: any) => {
      // 模拟上传延迟
      const delay = Math.random() * 3000 + 2000; // 2-5秒

      // 🎯 系统会自动处理取消，但用户也可以主动使用 AbortSignal 来更快响应
      const signal = context.instruction?.abortController?.signal;
      await cancellableDelay(delay, signal);

      return {
        filename: payload.filename,
        uploadedSize: payload.size,
        url: `https://cdn.example.com/${payload.filename}`,
      };
    },
  },
  "search.query": {
    meta: {
      description: "搜索查询",
      category: "debug" as const,
      resourceIdentifier: () => ["search:api"],
      priority: 5,
      timeout: 5000,
    },
    execute: async (payload: { query: string }, context: any) => {
      // 模拟搜索延迟
      const delay = Math.random() * 2000 + 1000; // 1-3秒

      // 🎯 系统会自动处理取消，用户代码可选使用 signal 来更快响应
      const signal = context.instruction?.abortController?.signal;
      await cancellableDelay(delay, signal);

      return {
        query: payload.query,
        results: Array.from({ length: Math.floor(Math.random() * 10) + 1 }, (_, i) => ({
          id: i + 1,
          title: `结果 ${i + 1} for "${payload.query}"`,
        })),
      };
    },
  },
  "analytics.track": {
    meta: {
      description: "埋点上报",
      category: "debug" as const,
      resourceIdentifier: () => ["analytics:collector"],
      priority: 1,
      timeout: 3000,
    },
    execute: async (payload: { event: string; data: any }, context: any) => {
      // 模拟上报延迟
      const delay = Math.random() * 1000 + 500; // 0.5-1.5秒

      // 🎯 系统会自动处理取消
      const signal = context.instruction?.abortController?.signal;
      await cancellableDelay(delay, signal);

      return {
        event: payload.event,
        tracked: true,
        timestamp: Date.now(),
      };
    },
  },
};





