import { cancellableDelay } from "../../src/debug";

export const LoadingStateDemoISA = {
  "demo.loading.save": {
    meta: {
      description: "保存资料（成功）",
      category: "debug" as const,
      resourceIdentifier: () => ["demo:profile"],
      priority: 5,
    },
    execute: async (
      payload: { nickname: string; bio: string; requestId: string },
      context: any
    ) => {
      const signal = context.instruction?.abortController?.signal;
      const latency = Math.floor(Math.random() * 900) + 800;
      await cancellableDelay(latency, signal);

      return {
        ok: true,
        requestId: payload.requestId,
        latency,
        profile: {
          nickname: payload.nickname,
          bio: payload.bio,
          updatedAt: new Date().toISOString(),
        },
      };
    },
  },

  "demo.loading.fail": {
    meta: {
      description: "保存资料（失败）",
      category: "debug" as const,
      resourceIdentifier: () => ["demo:profile"],
      priority: 5,
    },
    execute: async (
      payload: { nickname: string; bio: string; requestId: string },
      context: any
    ) => {
      const signal = context.instruction?.abortController?.signal;
      const latency = Math.floor(Math.random() * 700) + 600;
      await cancellableDelay(latency, signal);
      throw new Error(`模拟失败：服务暂时不可用（request=${payload.requestId}）`);
    },
  },
};

