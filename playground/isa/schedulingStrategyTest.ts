// 示例 ISA：调度策略测试页
export const SchedulingStrategyTestISA = {
  "test.merge_request": {
    meta: {
      description: "out-of-order 测试请求",
      category: "debug" as const,
      resourceIdentifier: (payload: any) => [`merge:resource`],
      priority: 5,
    },
    execute: async (payload: any) => {
      const startTime = Date.now();
      await new Promise((resolve) => setTimeout(resolve, payload.delay || 1000));
      const endTime = Date.now();
      return { id: payload.id, delay: payload.delay, duration: endTime - startTime };
    },
  },
  "test.concat_request": {
    meta: {
      description: "serial 测试请求",
      category: "debug" as const,
      resourceIdentifier: (payload: any) => [`concat:resource`],
      priority: 5,
    },
    execute: async (payload: any) => {
      const startTime = Date.now();
      await new Promise((resolve) => setTimeout(resolve, payload.delay || 1000));
      const endTime = Date.now();
      return {
        id: payload.id,
        delay: payload.delay,
        duration: endTime - startTime,
        timestamp: new Date().toLocaleTimeString(),
      };
    },
  },
  "test.switch_request": {
    meta: {
      description: "latest 测试请求",
      category: "debug" as const,
      resourceIdentifier: (payload: any) => [`switch:resource`],
      priority: 5,
    },
    execute: async (payload: any) => {
      const startTime = Date.now();
      await new Promise((resolve) => setTimeout(resolve, payload.delay || 1000));
      const endTime = Date.now();
      return {
        id: payload.id,
        delay: payload.delay,
        duration: endTime - startTime,
        timestamp: new Date().toLocaleTimeString(),
      };
    },
  },
};





