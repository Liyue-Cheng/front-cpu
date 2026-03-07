// 示例 ISA：流水线调试页
export const PipelineDebugISA = {
  "test.quick_success": {
    meta: {
      description: "立即成功测试",
      category: "debug" as const,
      resourceIdentifier: (payload: any) => [`quick:${payload.id || "default"}`],
      priority: 5,
    },
    execute: async (payload: any) => {
      return { success: true, data: payload };
    },
  },
  "test.delayed": {
    meta: {
      description: "延迟测试",
      category: "debug" as const,
      resourceIdentifier: (payload: any) => [`delayed:${payload.id || "default"}`],
      priority: 5,
    },
    execute: async (payload: any) => {
      await new Promise((resolve) => setTimeout(resolve, payload.delay || 2000));
      return { success: true, delayed: payload.delay };
    },
  },
  "test.fail": {
    meta: {
      description: "失败测试",
      category: "debug" as const,
      resourceIdentifier: () => ["fail:test"],
      priority: 5,
    },
    execute: async () => {
      throw new Error("测试失败");
    },
  },
  "test.conflict": {
    meta: {
      description: "资源冲突测试",
      category: "debug" as const,
      resourceIdentifier: () => ["shared:resource"],
      priority: 5,
    },
    execute: async (payload: any) => {
      await new Promise((resolve) => setTimeout(resolve, payload.delay || 1000));
      return { success: true, resource: "shared" };
    },
  },
};





