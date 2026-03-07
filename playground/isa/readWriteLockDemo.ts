import { cancellableDelay } from "../../src/debug";

// 示例 ISA：读写锁演示页
export const ReadWriteLockDemoISA = {
  "rw.read": {
    meta: {
      description: "读请求",
      category: "debug" as const,
      resourceIdentifier: (payload: { key: string }) => [
        { id: `rw:${payload.key}`, mode: "read" as const },
      ],
      priority: 5,
    },
    execute: async (payload: { delay: number }, context: any) => {
      const signal = context.instruction?.abortController?.signal;
      await cancellableDelay(payload.delay, signal);
      return { ok: true };
    },
  },
  "rw.write": {
    meta: {
      description: "写请求",
      category: "debug" as const,
      resourceIdentifier: (payload: { key: string }) => [
        { id: `rw:${payload.key}`, mode: "write" as const },
      ],
      priority: 7,
    },
    execute: async (payload: { delay: number }, context: any) => {
      const signal = context.instruction?.abortController?.signal;
      await cancellableDelay(payload.delay, signal);
      return { ok: true };
    },
  },
};





