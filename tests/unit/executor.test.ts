/**
 * Executor 注册测试——声明式执行的可插拔 transport
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  clearISA,
  registerExecutor,
  clearExecutors,
} from "../../src";
import { setLoggingProvider } from "../../src/logging/runtime";

const noopEventCollector = {
  onInstructionCreated: () => {},
  onInstructionCommitted: () => {},
  onInstructionCancelled: () => {},
  onInstructionFailed: () => {},
  onOptimisticApplied: () => {},
  onOptimisticRolledBack: () => {},
};

const noopConsole = {
  onInstructionCreated: () => {},
  onInstructionSuccess: () => {},
  onInstructionCancelled: () => {},
  onInstructionFailure: () => {},
  onOptimisticApplied: () => {},
  onOptimisticRolledBack: () => {},
};

let correlationCounter = 0;

beforeEach(() => {
  clearISA();
  clearExecutors();
  correlationCounter = 0;
  setCorrelationIdGenerator({
    generate: () => `corr-${++correlationCounter}`,
  });
  setLoggingProvider({
    cpuEventCollector: noopEventCollector,
    cpuConsole: noopConsole,
    captureCallSource: () => undefined,
  });
});

describe("Registered executors", () => {
  it("runs a globally registered executor with (config, payload, context, signal)", async () => {
    const executor = vi.fn(
      async (config: { channel: string }, payload: unknown) => ({
        via: config.channel,
        payload,
      })
    );
    registerExecutor("ipc", executor);
    registerISA({
      "doc.save": {
        meta: {
          description: "save via ipc",
          category: "task",
          resourceIdentifier: (p: { path: string }) => [`doc:${p.path}`],
          priority: 5,
        },
        executor: "ipc",
        config: { channel: "doc/save" },
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    const result = await pipeline.dispatch("doc.save", { path: "a.md", content: "x" });

    expect(result).toEqual({ via: "doc/save", payload: { path: "a.md", content: "x" } });
    expect(executor).toHaveBeenCalledTimes(1);
    const [config, payload, context, signal] = executor.mock.calls[0];
    expect(config).toEqual({ channel: "doc/save" });
    expect(payload).toEqual({ path: "a.md", content: "x" });
    expect(context.correlationId).toMatch(/^corr-/);
    expect(signal).toBeInstanceOf(AbortSignal);
    pipeline.stop();
  });

  it("instance-level executors override globals and stay isolated", async () => {
    registerExecutor("ipc", async () => "global");
    registerISA({
      "via.ipc": {
        meta: {
          description: "ipc op",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        executor: "ipc",
      },
    });

    const injected = new Pipeline({ executors: { ipc: async () => "instance" } });
    const plain = new Pipeline();
    injected.start();
    plain.start();

    expect(await injected.dispatch("via.ipc", {})).toBe("instance");
    expect(await plain.dispatch("via.ipc", {})).toBe("global"); // 兜底到全局
    injected.stop();
    plain.stop();
  });

  it("unknown executor rejects with a clear error", async () => {
    registerISA({
      "via.missing": {
        meta: {
          description: "missing executor",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        executor: "nonexistent",
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    await expect(pipeline.dispatch("via.missing", {})).rejects.toThrow(
      /未注册的 executor: "nonexistent"/
    );
    pipeline.stop();
  });

  it("executor takes precedence over request and execute", async () => {
    registerExecutor("winner", async () => "from-executor");
    const inlineExecute = vi.fn(async () => "from-execute");
    registerISA({
      "precedence.op": {
        meta: {
          description: "precedence",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        executor: "winner",
        execute: inlineExecute,
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    expect(await pipeline.dispatch("precedence.op", {})).toBe("from-executor");
    expect(inlineExecute).not.toHaveBeenCalled();
    pipeline.stop();
  });

  it("executor failures flow through the normal failure path", async () => {
    registerExecutor("flaky", async () => {
      throw new Error("transport down");
    });
    registerISA({
      "via.flaky": {
        meta: {
          description: "flaky transport",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        executor: "flaky",
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    await expect(pipeline.dispatch("via.flaky", {})).rejects.toThrow("transport down");
    expect(pipeline.getStatus().totalFailed).toBe(1);
    pipeline.stop();
  });
});
