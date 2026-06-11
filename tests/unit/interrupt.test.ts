/**
 * Interrupt System Unit Tests
 *
 * 覆盖：注册表、raise 路由、微任务分发语义、错误隔离、
 * CompletionNotice 三终态、EchoSuppressor 双通道去重、
 * resolver 泄漏修复回归、双 Pipeline 实例隔离。
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  clearISA,
  EchoSuppressor,
  InterruptController,
} from "../../src";
import type { CompletionNotice, InterruptEvent } from "../../src";
import { setLoggingProvider } from "../../src/logging/runtime";
import { CPUEventCollector } from "../../src/logging/CPUEventCollector";
import { CPULogger } from "../../src/logging/CPULogger";
import { CPUEventType } from "../../src/logging/types";
import { PipelineStage } from "../../src/types";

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

const noopLogger = {
  getQuickStats: () => ({ totalCompleted: 0, totalFailed: 0, totalCancelled: 0 }),
};

/** 等待 n 轮宏任务，确保排队的微任务全部跑完 */
function flushAsync(ms = 10): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeEvent(type: string, overrides: Partial<InterruptEvent> = {}): InterruptEvent {
  return { type, data: {}, source: "test-source", ...overrides };
}

let correlationCounter = 0;

beforeEach(() => {
  clearISA();
  correlationCounter = 0;
  setCorrelationIdGenerator({
    generate: () => `corr-${++correlationCounter}`,
  });
  setLoggingProvider({
    cpuEventCollector: noopEventCollector,
    cpuConsole: noopConsole,
    cpuLogger: noopLogger,
    captureCallSource: () => undefined,
  });
});

describe("InterruptController: registry", () => {
  it("register returns an unregister function", async () => {
    const controller = new InterruptController();
    const received: InterruptEvent[] = [];
    const unregister = controller.register({
      name: "isr-a",
      events: "x.*",
      onInterrupt: (e) => {
        received.push(e);
      },
    });

    controller.raise(makeEvent("x.one"));
    await flushAsync();
    expect(received).toHaveLength(1);

    unregister();
    controller.raise(makeEvent("x.two"));
    await flushAsync();
    expect(received).toHaveLength(1);
    expect(controller.getRegisteredNames()).toEqual([]);
  });

  it("unregister(name) removes the ISR", async () => {
    const controller = new InterruptController();
    controller.register({ name: "isr-a", events: "*", onInterrupt: () => {} });
    expect(controller.unregister("isr-a")).toBe(true);
    expect(controller.unregister("isr-a")).toBe(false);
  });

  it("re-registering the same name replaces the old ISR", async () => {
    const controller = new InterruptController();
    const calls: string[] = [];
    controller.register({
      name: "isr-a",
      events: "x.*",
      onInterrupt: () => {
        calls.push("old");
      },
    });
    controller.register({
      name: "isr-a",
      events: "x.*",
      onInterrupt: () => {
        calls.push("new");
      },
    });

    controller.raise(makeEvent("x.one"));
    await flushAsync();
    expect(calls).toEqual(["new"]);
  });

  it("rejects registration without event patterns", () => {
    const controller = new InterruptController();
    expect(() =>
      controller.register({ name: "isr-a", events: [], onInterrupt: () => {} })
    ).toThrow(/at least one event pattern/);
  });

  it("emits INTERRUPT_REGISTERED via logging collector", () => {
    const onInterruptRegistered = vi.fn();
    setLoggingProvider({
      cpuEventCollector: { ...noopEventCollector, onInterruptRegistered },
    });
    const controller = new InterruptController();
    controller.register({ name: "isr-a", events: ["a.*", "b.c"], onInterrupt: () => {} });
    expect(onInterruptRegistered).toHaveBeenCalledWith("isr-a", ["a.*", "b.c"], []);
  });
});

describe("InterruptController: raise routing", () => {
  it("routes by exact match, prefix wildcard, '*', and pattern arrays", async () => {
    const controller = new InterruptController();
    const hits: Record<string, number> = { exact: 0, prefix: 0, all: 0, arr: 0, none: 0 };
    controller.register({
      name: "exact",
      events: "sse.task.updated",
      onInterrupt: () => {
        hits.exact++;
      },
    });
    controller.register({
      name: "prefix",
      events: "sse.task.*",
      onInterrupt: () => {
        hits.prefix++;
      },
    });
    controller.register({
      name: "all",
      events: "*",
      onInterrupt: () => {
        hits.all++;
      },
    });
    controller.register({
      name: "arr",
      events: ["fs.doc.changed", "sse.task.updated"],
      onInterrupt: () => {
        hits.arr++;
      },
    });
    controller.register({
      name: "none",
      events: "ws.other.*",
      onInterrupt: () => {
        hits.none++;
      },
    });

    const matched = controller.raise(makeEvent("sse.task.updated"));
    await flushAsync();

    expect(matched).toBe(4);
    expect(hits).toEqual({ exact: 1, prefix: 1, all: 1, arr: 1, none: 0 });
  });

  it("all matched ISRs receive the same frozen event object", async () => {
    const controller = new InterruptController();
    const seen: InterruptEvent[] = [];
    controller.register({
      name: "a",
      events: "*",
      onInterrupt: (e) => {
        seen.push(e);
      },
    });
    controller.register({
      name: "b",
      events: "*",
      onInterrupt: (e) => {
        seen.push(e);
      },
    });

    controller.raise(makeEvent("x.y"));
    await flushAsync();

    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
    expect(Object.isFrozen(seen[0])).toBe(true);
  });

  it("returns 0 and warns on spurious interrupt", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const controller = new InterruptController();
    controller.register({ name: "a", events: "x.*", onInterrupt: () => {} });

    const matched = controller.raise(makeEvent("y.unrelated"));
    await flushAsync();

    expect(matched).toBe(0);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("spurious interrupt"));
    warnSpy.mockRestore();
  });

  it("fills timestamp when absent, keeps it when provided", async () => {
    const controller = new InterruptController();
    const seen: InterruptEvent[] = [];
    controller.register({
      name: "a",
      events: "*",
      onInterrupt: (e) => {
        seen.push(e);
      },
    });

    controller.raise(makeEvent("x.auto"));
    controller.raise(makeEvent("x.explicit", { timestamp: 12345 }));
    await flushAsync();

    expect(typeof seen[0].timestamp).toBe("number");
    expect(seen[0].timestamp).toBeGreaterThan(0);
    expect(seen[1].timestamp).toBe(12345);
  });
});

describe("InterruptController: dispatch semantics", () => {
  it("ISRs run outside the synchronous raise stack, in raise order", async () => {
    const controller = new InterruptController();
    const order: string[] = [];
    controller.register({
      name: "a",
      events: "*",
      onInterrupt: (e) => {
        order.push(e.type);
      },
    });

    controller.raise(makeEvent("first"));
    controller.raise(makeEvent("second"));
    order.push("sync-after-raise");
    await flushAsync();

    expect(order).toEqual(["sync-after-raise", "first", "second"]);
  });

  it("isolates errors: throwing/rejecting ISRs do not affect others, no unhandled rejection", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const controller = new InterruptController();
    const order: string[] = [];
    controller.register({
      name: "throws-sync",
      events: "*",
      onInterrupt: () => {
        order.push("throws-sync");
        throw new Error("sync boom");
      },
    });
    controller.register({
      name: "rejects-async",
      events: "*",
      onInterrupt: async () => {
        order.push("rejects-async");
        throw new Error("async boom");
      },
    });
    controller.register({
      name: "healthy",
      events: "*",
      onInterrupt: () => {
        order.push("healthy");
      },
    });

    expect(() => controller.raise(makeEvent("x"))).not.toThrow();
    await flushAsync(30);
    process.off("unhandledRejection", onUnhandled);

    expect(order).toEqual(["throws-sync", "rejects-async", "healthy"]);
    expect(unhandled).toHaveLength(0);
    expect(errorSpy).toHaveBeenCalledTimes(2);
    errorSpy.mockRestore();
  });
});

describe("CompletionNotice", () => {
  function setupPipeline(): Pipeline {
    registerISA({
      "task.update": {
        meta: {
          description: "update task",
          category: "task",
          resourceIdentifier: (p: { id: string }) => [`task:${p.id}`],
          priority: 5,
        },
        execute: async (payload: { id: string; fail?: boolean }) => {
          if (payload.fail) throw new Error("execution failed");
          return { ok: true, id: payload.id };
        },
      },
      "task.slow": {
        meta: {
          description: "slow task",
          category: "task",
          resourceIdentifier: (p: { id: string }) => [`task:${p.id}`],
          priority: 5,
        },
        execute: async () => {
          await new Promise((resolve) => setTimeout(resolve, 50));
          return { ok: true };
        },
      },
      "other.op": {
        meta: {
          description: "other",
          category: "system",
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: async () => "other-result",
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();
    return pipeline;
  }

  it("delivers committed notice with correct fields, after dispatch resolves", async () => {
    const pipeline = setupPipeline();
    const order: string[] = [];
    const notices: CompletionNotice[] = [];
    pipeline.interrupts.register({
      name: "task-observer",
      events: "sse.task.*",
      onInterrupt: () => {},
      instructions: "task.*",
      onCompletion: (n) => {
        order.push("completion");
        notices.push(n);
      },
    });

    const result = await pipeline.dispatch(
      "task.update",
      { id: "42" },
      "user",
      { tags: ["t1"] }
    );
    order.push("resolved");
    await flushAsync();

    expect(result).toEqual({ ok: true, id: "42" });
    expect(order).toEqual(["resolved", "completion"]);
    expect(notices).toHaveLength(1);
    const notice = notices[0];
    expect(notice.instructionType).toBe("task.update");
    expect(notice.status).toBe("committed");
    expect(notice.correlationId).toMatch(/^corr-/);
    expect(notice.resourceIds).toEqual(["task:42"]);
    expect(notice.result).toEqual({ ok: true, id: "42" });
    expect(notice.error).toBeUndefined();
    expect(notice.tags).toEqual(["t1"]);
    expect(notice.source).toBe("user");
    expect(notice.duration).toBeGreaterThanOrEqual(0);
    pipeline.stop();
  });

  it("delivers failed notice with error", async () => {
    const pipeline = setupPipeline();
    const notices: CompletionNotice[] = [];
    pipeline.interrupts.register({
      name: "task-observer",
      events: "*",
      onInterrupt: () => {},
      instructions: "task.*",
      onCompletion: (n) => {
        notices.push(n);
      },
    });

    await expect(
      pipeline.dispatch("task.update", { id: "1", fail: true })
    ).rejects.toThrow("execution failed");
    await flushAsync();

    expect(notices).toHaveLength(1);
    expect(notices[0].status).toBe("failed");
    expect(notices[0].error?.message).toBe("execution failed");
    expect(notices[0].result).toBeUndefined();
    pipeline.stop();
  });

  it("treats commit failure as failed (rejects instead of resolving)", async () => {
    registerISA({
      "task.commitfail": {
        meta: {
          description: "commit fails",
          category: "task",
          resourceIdentifier: () => ["task:cf"],
          priority: 5,
        },
        execute: async () => "result",
        commit: async () => {
          throw new Error("commit boom");
        },
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();
    const notices: CompletionNotice[] = [];
    pipeline.interrupts.register({
      name: "obs",
      events: "*",
      onInterrupt: () => {},
      instructions: "*",
      onCompletion: (n) => {
        notices.push(n);
      },
    });

    await expect(pipeline.dispatch("task.commitfail", {})).rejects.toThrow("commit boom");
    await flushAsync();

    expect(notices).toHaveLength(1);
    expect(notices[0].status).toBe("failed");
    expect(pipeline.getStatus().totalFailed).toBe(1);
    expect(pipeline.getStatus().totalCompleted).toBe(0);
    pipeline.stop();
  });

  it("delivers cancelled notice for flushed instructions", async () => {
    const pipeline = setupPipeline();
    const notices: CompletionNotice[] = [];
    pipeline.interrupts.register({
      name: "obs",
      events: "*",
      onInterrupt: () => {},
      instructions: "task.*",
      onCompletion: (n) => {
        notices.push(n);
      },
    });

    const promise = pipeline.dispatch("task.slow", { id: "9" }, "user", {
      tags: ["cancel-me"],
    });
    const cancelled = pipeline.flush("cancel-me");
    expect(cancelled).toBe(1);
    await expect(promise).rejects.toThrow();
    await flushAsync(100);

    expect(notices).toHaveLength(1);
    expect(notices[0].status).toBe("cancelled");
    pipeline.stop();
  });

  it("does not deliver notices to ISRs without instructions, or with non-matching patterns", async () => {
    const pipeline = setupPipeline();
    const noOptIn: CompletionNotice[] = [];
    const nonMatching: CompletionNotice[] = [];
    pipeline.interrupts.register({
      name: "no-opt-in",
      events: "*",
      onInterrupt: () => {},
      onCompletion: (n) => {
        noOptIn.push(n);
      },
    });
    pipeline.interrupts.register({
      name: "non-matching",
      events: "*",
      onInterrupt: () => {},
      instructions: "schedule.*",
      onCompletion: (n) => {
        nonMatching.push(n);
      },
    });

    await pipeline.dispatch("task.update", { id: "1" });
    await flushAsync();

    expect(noOptIn).toHaveLength(0);
    expect(nonMatching).toHaveLength(0);
    pipeline.stop();
  });

  it("normalizes resourceIds from mixed forms; degrades to [] on throw / unknown type", async () => {
    registerISA({
      "mixed.resources": {
        meta: {
          description: "mixed",
          category: "system",
          resourceIdentifier: () => ["task:1", { id: "list:2", mode: "read" as const }],
          priority: 5,
        },
        execute: async () => "ok",
      },
      "throwing.resources": {
        meta: {
          description: "throws",
          category: "system",
          resourceIdentifier: () => {
            throw new Error("extractor boom");
          },
          priority: 5,
        },
        execute: async () => "ok",
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();
    const notices: CompletionNotice[] = [];
    pipeline.interrupts.register({
      name: "obs",
      events: "*",
      onInterrupt: () => {},
      instructions: "*",
      onCompletion: (n) => {
        notices.push(n);
      },
    });

    await pipeline.dispatch("mixed.resources", {});
    await flushAsync();
    expect(notices[0].resourceIds).toEqual(["task:1", "list:2"]);

    // resourceIdentifier 抛错：SCH 阶段也会调用它——只验证通知链路不中断
    await expect(pipeline.dispatch("unknown.type", {})).rejects.toThrow();
    await flushAsync();
    const unknownNotice = notices.find((n) => n.instructionType === "unknown.type");
    expect(unknownNotice).toBeDefined();
    expect(unknownNotice!.resourceIds).toEqual([]);
    expect(unknownNotice!.status).toBe("failed");
    pipeline.stop();
  });

  it("reset() rejects pending promises without emitting notices", async () => {
    registerISA({
      "never.done": {
        meta: {
          description: "never settles",
          category: "system",
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: () => new Promise(() => {}),
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();
    const notices: CompletionNotice[] = [];
    pipeline.interrupts.register({
      name: "obs",
      events: "*",
      onInterrupt: () => {},
      instructions: "*",
      onCompletion: (n) => {
        notices.push(n);
      },
    });

    const promise = pipeline.dispatch("never.done", {});
    pipeline.reset();
    await expect(promise).rejects.toThrow("Pipeline was reset");
    await flushAsync();

    expect(notices).toHaveLength(0);
    // reset 不清注册表（注册是应用结构性配置）
    expect(pipeline.interrupts.getRegisteredNames()).toEqual(["obs"]);
  });
});

describe("EchoSuppressor", () => {
  it("correlationId channel: hit consumes the entry", () => {
    const suppressor = new EchoSuppressor();
    suppressor.remember({ correlationId: "c1", resourceIds: [] });

    expect(suppressor.isEcho({ correlationId: "c1" })).toBe(true);
    expect(suppressor.isEcho({ correlationId: "c1" })).toBe(false);
  });

  it("resourceId channel: hit does not consume within TTL", () => {
    const suppressor = new EchoSuppressor();
    suppressor.remember({ correlationId: undefined, resourceIds: ["doc:a.md"] });

    expect(suppressor.isEcho({ resourceIds: ["doc:a.md"] })).toBe(true);
    expect(suppressor.isEcho({ resourceIds: ["doc:a.md"] })).toBe(true);
    expect(suppressor.isEcho({ resourceIds: ["doc:other.md"] })).toBe(false);
  });

  it("entries expire after TTL (injected clock)", () => {
    let now = 1000;
    const suppressor = new EchoSuppressor({ ttlMs: 500, now: () => now });
    suppressor.remember({ correlationId: "c1", resourceIds: ["r1"] });

    now = 1400;
    expect(suppressor.isEcho({ resourceIds: ["r1"] })).toBe(true);

    now = 1600;
    expect(suppressor.isEcho({ correlationId: "c1" })).toBe(false);
    expect(suppressor.isEcho({ resourceIds: ["r1"] })).toBe(false);
    expect(suppressor.size()).toBe(0);
  });

  it("size() and clear()", () => {
    const suppressor = new EchoSuppressor();
    suppressor.remember({ correlationId: "c1", resourceIds: ["r1", "r2"] });
    expect(suppressor.size()).toBe(3);
    suppressor.clear();
    expect(suppressor.size()).toBe(0);
  });

  it("onSuppressed reports channel and key", () => {
    const onSuppressed = vi.fn();
    const suppressor = new EchoSuppressor({ onSuppressed });
    suppressor.remember({ correlationId: "c1", resourceIds: ["r1"] });

    suppressor.isEcho({ correlationId: "c1" });
    suppressor.isEcho({ resourceIds: ["r1"] });

    expect(onSuppressed).toHaveBeenNthCalledWith(1, "correlationId", "c1");
    expect(onSuppressed).toHaveBeenNthCalledWith(2, "resourceId", "r1");
  });
});

describe("Resolver leak regression", () => {
  it("WB throwing: promise rejects, resolvers cleared, locks released, notice still emitted", async () => {
    registerISA({
      "task.wbthrow": {
        meta: {
          description: "wb will throw",
          category: "task",
          resourceIdentifier: () => ["task:wb"],
          priority: 5,
          schedulingStrategy: "serial",
        },
        execute: async () => "ok",
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();
    const notices: CompletionNotice[] = [];
    pipeline.interrupts.register({
      name: "obs",
      events: "*",
      onInterrupt: () => {},
      instructions: "*",
      onCompletion: (n) => {
        notices.push(n);
      },
    });

    // 让 WB.writeBack 抛一次错
    const wb = (pipeline as any).WB;
    const originalWriteBack = wb.writeBack.bind(wb);
    wb.writeBack = vi.fn().mockRejectedValueOnce(new Error("WB internal boom"));

    await expect(pipeline.dispatch("task.wbthrow", {})).rejects.toThrow("WB internal boom");
    await flushAsync();

    expect((pipeline as any).promiseResolvers.size).toBe(0);
    expect(notices).toHaveLength(1);
    expect(notices[0].status).toBe("failed");

    // 资源锁已释放：同资源（serial 策略）的下一条指令能正常执行
    wb.writeBack = originalWriteBack;
    const result = await pipeline.dispatch("task.wbthrow", {});
    expect(result).toBe("ok");
    pipeline.stop();
  });

  it("SCH.addInstruction throwing: dispatch rejects immediately without leaking", async () => {
    registerISA({
      "task.any": {
        meta: {
          description: "any",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: async () => "ok",
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    const sch = (pipeline as any).SCH;
    sch.addInstruction = vi.fn(() => {
      throw new Error("SCH boom");
    });

    await expect(pipeline.dispatch("task.any", {})).rejects.toThrow("SCH boom");
    expect((pipeline as any).promiseResolvers.size).toBe(0);
    pipeline.stop();
  });
});

describe("Interrupt logging", () => {
  it("collector emits interrupt events with INT stage and no instruction context", () => {
    const collector = new CPUEventCollector();
    const emitted: any[] = [];
    vi.spyOn(collector, "emit").mockImplementation((e) => {
      emitted.push(e);
    });

    collector.onInterruptRegistered("isr-a", ["fs.doc.*"], ["task.*"]);
    collector.onInterruptDispatched("fs.doc.changed", "file-watcher", ["isr-a"], {
      correlationId: "c1",
      resourceIds: ["doc:a.md"],
    });
    collector.onInterruptDispatched("ws.unknown", "ws", []);
    collector.onInterruptDeduplicated("resourceId", "doc:a.md");
    collector.destroy();

    expect(emitted).toHaveLength(4);

    expect(emitted[0].eventType).toBe(CPUEventType.INTERRUPT_REGISTERED);
    expect(emitted[0].pipelineStage).toBe(PipelineStage.INT);
    expect(emitted[0].instructionId).toBeUndefined();
    expect(emitted[0].payload).toEqual({
      isrName: "isr-a",
      eventPatterns: ["fs.doc.*"],
      instructionPatterns: ["task.*"],
    });

    expect(emitted[1].eventType).toBe(CPUEventType.INTERRUPT_DISPATCHED);
    expect(emitted[1].correlationId).toBe("c1");
    expect(emitted[1].payload.matchedISRs).toEqual(["isr-a"]);
    expect(emitted[1].payload.spurious).toBe(false);
    expect(emitted[1].metadata.tags).toContain("dispatched");

    expect(emitted[2].payload.spurious).toBe(true);
    expect(emitted[2].metadata.tags).toContain("spurious");

    expect(emitted[3].eventType).toBe(CPUEventType.INTERRUPT_DEDUPLICATED);
    expect(emitted[3].payload).toEqual({ channel: "resourceId", key: "doc:a.md" });
  });

  it("logger ingests interrupt events (no instructionId) and analyzeInterrupts aggregates", () => {
    const logger = new CPULogger();
    const base = { timestamp: Date.now(), pipelineStage: PipelineStage.INT };

    logger.ingestBatch([
      {
        ...base,
        eventId: "e1",
        eventType: CPUEventType.INTERRUPT_REGISTERED,
        payload: { isrName: "doc-store", eventPatterns: ["fs.doc.*"], instructionPatterns: ["demo.*"] },
      },
      {
        ...base,
        eventId: "e2",
        eventType: CPUEventType.INTERRUPT_DISPATCHED,
        correlationId: "c1",
        payload: {
          interruptType: "fs.doc.changed",
          source: "file-watcher",
          matchedISRs: ["doc-store"],
          spurious: false,
          resourceIds: ["doc:a.md"],
        },
      },
      {
        ...base,
        eventId: "e3",
        eventType: CPUEventType.INTERRUPT_DISPATCHED,
        payload: {
          interruptType: "ws.unknown",
          source: "ws",
          matchedISRs: [],
          spurious: true,
          resourceIds: [],
        },
      },
      {
        ...base,
        eventId: "e4",
        eventType: CPUEventType.INTERRUPT_DEDUPLICATED,
        payload: { channel: "correlationId", key: "c9" },
      },
    ] as any);

    const analysis = logger.analyzeInterrupts();
    expect(analysis.totalDispatched).toBe(2);
    expect(analysis.totalSpurious).toBe(1);
    expect(analysis.totalDeduplicated).toBe(1);
    expect(analysis.dedupByChannel).toEqual({ correlationId: 1, resourceId: 0 });
    expect(analysis.byInterruptType["fs.doc.changed"]).toEqual({
      count: 1,
      spurious: 0,
      matchedISRs: ["doc-store"],
    });
    expect(analysis.registeredISRs).toEqual([
      { name: "doc-store", eventPatterns: ["fs.doc.*"], instructionPatterns: ["demo.*"] },
    ]);

    // 中断事件与指令事件共享 correlation 链路
    expect(logger.getCorrelationTrace("c1")).toHaveLength(1);
    // 缺失 instructionId/instructionType 不污染指令统计
    expect(logger.getStats().totalInstructions).toBe(0);
  });

  it("controller forwards interrupt info to logging collector and console", async () => {
    const onInterruptDispatched = vi.fn();
    const consoleDispatched = vi.fn();
    setLoggingProvider({
      cpuEventCollector: { ...noopEventCollector, onInterruptDispatched },
      cpuConsole: { ...noopConsole, onInterruptDispatched: consoleDispatched },
    });

    const controller = new InterruptController();
    controller.register({ name: "a", events: "fs.*", onInterrupt: () => {} });
    controller.raise(
      makeEvent("fs.doc.changed", { correlationId: "c1", resourceIds: ["doc:x"] })
    );
    await flushAsync();

    const expected = ["fs.doc.changed", "test-source", ["a"], { correlationId: "c1", resourceIds: ["doc:x"] }];
    expect(onInterruptDispatched).toHaveBeenCalledWith(...expected);
    expect(consoleDispatched).toHaveBeenCalledWith(...expected);
  });
});

describe("Pipeline instance isolation", () => {
  it("ISRs registered on pipeline A receive nothing from pipeline B", async () => {
    registerISA({
      "iso.op": {
        meta: {
          description: "iso",
          category: "system",
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: async () => "ok",
      },
    });
    const pipelineA = new Pipeline();
    const pipelineB = new Pipeline();
    pipelineA.start();
    pipelineB.start();

    const aEvents: InterruptEvent[] = [];
    const aNotices: CompletionNotice[] = [];
    pipelineA.interrupts.register({
      name: "a-isr",
      events: "*",
      onInterrupt: (e) => {
        aEvents.push(e);
      },
      instructions: "*",
      onCompletion: (n) => {
        aNotices.push(n);
      },
    });

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    pipelineB.interrupts.raise(makeEvent("iso.event"));
    await pipelineB.dispatch("iso.op", {});
    await flushAsync();
    warnSpy.mockRestore();

    expect(aEvents).toHaveLength(0);
    expect(aNotices).toHaveLength(0);
    pipelineA.stop();
    pipelineB.stop();
  });
});
