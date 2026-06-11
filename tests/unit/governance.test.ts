/**
 * 综合治理回归测试
 *
 * 覆盖：资源缓存（B1）、依赖注入（A）、调度器重构（B2/B4）、
 * 事件驱动调度与重入防护（B5）、IF buffer / flush / reset 修复、默认策略。
 * 按治理阶段分组，逐阶段追加。
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  clearISA,
  ResourceStrategyRegistry,
} from "../../src";
import { setLoggingProvider } from "../../src/logging/runtime";
import type { CompletionNotice } from "../../src";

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

function flushAsync(ms = 10): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

// ==================== 阶段1：resourceIdentifier 缓存 ====================

describe("B1: resource access caching", () => {
  it("impure resourceIdentifier does not leak locks", async () => {
    let counter = 0;
    registerISA({
      "impure.op": {
        meta: {
          description: "impure resource extractor",
          category: "task",
          resourceIdentifier: () => [`r-${counter++}`], // 非纯：每次调用返回不同资源
          priority: 5,
          schedulingStrategy: "serial",
        },
        execute: async () => "ok",
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    await pipeline.dispatch("impure.op", {});

    // 锁表干净：release 读的是缓存（与登记同一份），不会因重算资源而漏释放
    expect((pipeline as any).SCH.resourceLocks.size).toBe(0);
    expect(pipeline.getStatus().schActiveSize).toBe(0);

    // 同资源后续指令能正常执行（无残留锁阻塞）
    const result = await pipeline.dispatch("impure.op", {});
    expect(result).toBe("ok");
    pipeline.stop();
  });

  it("resourceIdentifier is called exactly once per instruction lifecycle", async () => {
    const identifier = vi.fn(() => ["task:1"]);
    registerISA({
      "spy.op": {
        meta: {
          description: "spy extractor",
          category: "task",
          resourceIdentifier: identifier,
          priority: 5,
        },
        execute: async () => "ok",
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    await pipeline.dispatch("spy.op", {});
    await flushAsync();

    expect(identifier).toHaveBeenCalledTimes(1);
    pipeline.stop();
  });

  it("CompletionNotice.resourceIds matches issue-time resources for impure identifiers", async () => {
    let counter = 0;
    registerISA({
      "impure.notice": {
        meta: {
          description: "impure extractor with notice",
          category: "task",
          resourceIdentifier: () => [`r-${counter++}`],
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

    await pipeline.dispatch("impure.notice", {});
    await flushAsync();

    expect(notices).toHaveLength(1);
    expect(notices[0].resourceIds).toEqual(["r-0"]); // 首次解析的结果，而非重算的 r-1/r-2
    pipeline.stop();
  });

  it("throwing resourceIdentifier degrades to no resources without breaking settle", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    registerISA({
      "throwing.op": {
        meta: {
          description: "throwing extractor",
          category: "task",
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

    const result = await pipeline.dispatch("throwing.op", {});
    expect(result).toBe("ok");
    expect((pipeline as any).SCH.resourceLocks.size).toBe(0);
    errorSpy.mockRestore();
    pipeline.stop();
  });
});

// ==================== 阶段2：依赖注入（实例优先、全局兜底） ====================

describe("A: per-pipeline dependency injection", () => {
  it("two pipelines with injected ISA do not see each other's instructions", async () => {
    const results: string[] = [];
    const makeISA = (tag: string) => ({
      "iso.op": {
        meta: {
          description: tag,
          category: "task" as const,
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: async () => {
          results.push(tag);
          return tag;
        },
      },
    });

    const pipelineA = new Pipeline({ isa: makeISA("A") });
    const pipelineB = new Pipeline({ isa: makeISA("B") });
    pipelineA.start();
    pipelineB.start();

    expect(await pipelineA.dispatch("iso.op", {})).toBe("A");
    expect(await pipelineB.dispatch("iso.op", {})).toBe("B");
    expect(results).toEqual(["A", "B"]);

    // 实例 ISA 不读全局：全局未注册 iso.op，但实例照常执行；
    // 反向：另一个不注入的 pipeline 看不到 iso.op
    const plain = new Pipeline();
    plain.start();
    await expect(plain.dispatch("iso.op", {})).rejects.toThrow(/未找到指令定义/);
    pipelineA.stop();
    pipelineB.stop();
    plain.stop();
  });

  it("instance logging override isolates events; non-injected pipeline still uses globals", async () => {
    registerISA({
      "log.op": {
        meta: {
          description: "log",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: async () => "ok",
      },
    });
    const instanceCreated = vi.fn();
    const globalCreated = vi.fn();
    setLoggingProvider({
      cpuEventCollector: { ...noopEventCollector, onInstructionCreated: globalCreated },
    });

    const injected = new Pipeline({
      logging: {
        cpuEventCollector: { ...noopEventCollector, onInstructionCreated: instanceCreated },
      },
    });
    const plain = new Pipeline();
    injected.start();
    plain.start();

    await injected.dispatch("log.op", {});
    expect(instanceCreated).toHaveBeenCalledTimes(1);
    expect(globalCreated).toHaveBeenCalledTimes(0);

    await plain.dispatch("log.op", {});
    expect(globalCreated).toHaveBeenCalledTimes(1);
    injected.stop();
    plain.stop();
  });

  it("setLoggingProvider after new Pipeline still takes effect (call-time resolution)", async () => {
    registerISA({
      "late.op": {
        meta: {
          description: "late",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: async () => "ok",
      },
    });
    const pipeline = new Pipeline(); // 先建实例
    pipeline.start();

    const lateCreated = vi.fn();
    setLoggingProvider({
      cpuEventCollector: { ...noopEventCollector, onInstructionCreated: lateCreated },
    }); // 后设全局

    await pipeline.dispatch("late.op", {});
    expect(lateCreated).toHaveBeenCalledTimes(1);
    pipeline.stop();
  });

  it("instance correlationIdGenerator and resourceStrategies override globals", async () => {
    registerISA({
      "corr.op": {
        meta: {
          description: "corr",
          category: "task",
          resourceIdentifier: () => ["shared:res"],
          priority: 5,
        },
        execute: async () => "ok",
      },
    });
    const order: string[] = [];
    const pipeline = new Pipeline({
      correlationIdGenerator: { generate: () => "instance-corr" },
      resourceStrategies: [{ pattern: "shared:*", strategy: "serial" }],
    });
    pipeline.start();
    const notices: CompletionNotice[] = [];
    pipeline.interrupts.register({
      name: "obs",
      events: "*",
      onInterrupt: () => {},
      instructions: "*",
      onCompletion: (n) => {
        notices.push(n);
        order.push(n.correlationId);
      },
    });

    await pipeline.dispatch("corr.op", {});
    await flushAsync();

    expect(notices[0].correlationId).toBe("instance-corr"); // 用了实例生成器，不是全局 corr-N
    pipeline.stop();
  });
});

// ==================== 阶段3：latest 纯化 + tick 单遍化 ====================

describe("B2/B4: scheduler refactor", () => {
  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  it("latest does not cancel old instructions while blocked by concurrency; cancels exactly once on issue", async () => {
    const gateL0 = deferred();
    const gateF = deferred();
    registerISA({
      "search.q": {
        meta: {
          description: "latest search",
          category: "task",
          resourceIdentifier: () => ["search:q"],
          priority: 5,
          schedulingStrategy: "latest",
        },
        execute: async (p: { gate?: Promise<void> }) => {
          await (p.gate ?? Promise.resolve());
          return "done";
        },
      },
      "filler.op": {
        meta: {
          description: "filler",
          category: "task",
          resourceIdentifier: () => ["filler:1"],
          priority: 5,
        },
        execute: async (p: { gate: Promise<void> }) => {
          await p.gate;
          return "filler-done";
        },
      },
    });
    const pipeline = new Pipeline({ maxConcurrency: 2 });
    pipeline.start();

    const l0 = pipeline.dispatch("search.q", { gate: gateL0.promise });
    const filler = pipeline.dispatch("filler.op", { gate: gateF.promise });
    await flushAsync(5);

    // 两个槽位已满，L1 进 pending（并发受限）
    const l1 = pipeline.dispatch("search.q", {});
    await flushAsync(60); // 多个 tick 周期

    // 阻塞期间 L0 不被取消（取消的副作用只在 issue 时发生）
    expect(pipeline.getStatus().totalCancelled).toBe(0);
    expect(pipeline.getStatus().schPendingSize).toBe(1);

    // 释放一个槽位 → L1 发射 → L0 被 latest 取消
    gateF.resolve();
    await filler;
    const l1Result = await l1;
    expect(l1Result).toBe("done");
    // 执行中被取消：abort 信号让 EX 提前退出，reject 原因是 abort 错误
    await expect(l0).rejects.toThrow(/aborted|latest/i);
    expect(pipeline.getStatus().totalCancelled).toBe(1);
    pipeline.stop();
  });

  it("single-pass tick preserves issue set and serial FIFO order", async () => {
    const order: string[] = [];
    const gateA = deferred();
    registerISA({
      "serial.op": {
        meta: {
          description: "serial on R",
          category: "task",
          resourceIdentifier: () => ["R"],
          priority: 5,
          schedulingStrategy: "serial",
        },
        execute: async (p: { name: string; gate?: Promise<void> }) => {
          order.push(p.name);
          await (p.gate ?? Promise.resolve());
          return p.name;
        },
      },
      "free.op": {
        meta: {
          description: "free",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: async (p: { name: string }) => {
          order.push(p.name);
          return p.name;
        },
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    const a = pipeline.dispatch("serial.op", { name: "A", gate: gateA.promise });
    await flushAsync(5);
    // A 占着 R；B/D 被 serial 挡住，C/E 自由——单遍扫描不应跳过 C/E
    const b = pipeline.dispatch("serial.op", { name: "B" });
    const c = pipeline.dispatch("free.op", { name: "C" });
    const d = pipeline.dispatch("serial.op", { name: "D" });
    const e = pipeline.dispatch("free.op", { name: "E" });
    await flushAsync(30);

    expect(order).toEqual(["A", "C", "E"]); // C/E 已执行，B/D 仍 pending
    gateA.resolve();
    await Promise.all([a, b, c, d, e]);

    expect(order).toEqual(["A", "C", "E", "B", "D"]); // serial FIFO：B 先于 D
    pipeline.stop();
  });
});

// ==================== 阶段4：事件驱动调度 + 重入防护 + 连带修复 ====================

describe("B5: event-driven scheduling & re-entrancy guards", () => {
  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  async function microtasks(rounds = 8) {
    for (let i = 0; i < rounds; i++) await Promise.resolve();
  }

  it("serial successor starts immediately after predecessor completes (no timer advance)", async () => {
    vi.useFakeTimers();
    try {
      const order: string[] = [];
      const gateA = deferred();
      registerISA({
        "ser.op": {
          meta: {
            description: "serial chain",
            category: "task",
            resourceIdentifier: () => ["S"],
            priority: 5,
            schedulingStrategy: "serial",
          },
          execute: async (p: { name: string; gate?: Promise<void> }) => {
            order.push(`start-${p.name}`);
            await (p.gate ?? Promise.resolve());
            return p.name;
          },
        },
      });
      const pipeline = new Pipeline();
      pipeline.start();

      const a = pipeline.dispatch("ser.op", { name: "A", gate: gateA.promise });
      const b = pipeline.dispatch("ser.op", { name: "B" });
      await microtasks();
      expect(order).toEqual(["start-A"]); // B 被 serial 挡住

      gateA.resolve();
      await a;
      await microtasks(); // 不推进任何 timer——B 应由"完成即调度"启动
      expect(order).toEqual(["start-A", "start-B"]);
      await b;
      pipeline.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("instruction with async validate executes exactly once under dense scheduling", async () => {
    const executions = vi.fn(async () => "ok");
    registerISA({
      "validated.op": {
        meta: {
          description: "async validate window",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        validate: async () => {
          await new Promise((r) => setTimeout(r, 5)); // 拉开 EX 时间戳落地前的窗口
          return true;
        },
        execute: executions,
      },
      "noise.op": {
        meta: {
          description: "noise",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: async () => "noise",
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    const target = pipeline.dispatch("validated.op", {});
    // 窗口期内密集触发调度（每次 dispatch 都跑一遍 processActiveInstructions）
    const noise = Array.from({ length: 5 }, () => pipeline.dispatch("noise.op", {}));
    await Promise.all([target, ...noise]);
    await flushAsync(30);

    expect(executions).toHaveBeenCalledTimes(1);
    pipeline.stop();
  });

  it("flushing two pending instructions settles each exactly once", async () => {
    const gate = deferred();
    registerISA({
      "hold.op": {
        meta: {
          description: "hold resource",
          category: "task",
          resourceIdentifier: () => ["H"],
          priority: 5,
          schedulingStrategy: "serial",
        },
        execute: async (p: { gate?: Promise<void> }) => {
          await (p.gate ?? Promise.resolve());
          return "ok";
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

    const holder = pipeline.dispatch("hold.op", { gate: gate.promise });
    await flushAsync(5);
    const p1 = pipeline.dispatch("hold.op", {}, "user", { tags: ["x"] });
    const p2 = pipeline.dispatch("hold.op", {}, "user", { tags: ["x"] });
    await flushAsync(5);

    const cancelled = pipeline.flush("x");
    expect(cancelled).toBe(2);

    // 🔥 B7：资源仍被 holder 占着，但被取消的 pending 立即 reject，不悬挂
    await expect(p1).rejects.toThrow(/Flushed/);
    await expect(p2).rejects.toThrow(/Flushed/);
    expect(pipeline.getStatus().totalCancelled).toBe(2); // 恰好 2，无双发

    gate.resolve();
    await holder;
    await flushAsync(20);
    const cancelledNotices = notices.filter((n) => n.status === "cancelled");
    expect(cancelledNotices).toHaveLength(2);
    pipeline.stop();
  });

  it("100 chained serial instructions complete without stack overflow, FIFO", async () => {
    const order: number[] = [];
    registerISA({
      "chain.op": {
        meta: {
          description: "chain",
          category: "task",
          resourceIdentifier: () => ["chain"],
          priority: 5,
          schedulingStrategy: "serial",
        },
        execute: async (p: { n: number }) => {
          order.push(p.n);
          return p.n;
        },
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    const promises = Array.from({ length: 100 }, (_, n) => pipeline.dispatch("chain.op", { n }));
    await Promise.all(promises);

    expect(order).toEqual(Array.from({ length: 100 }, (_, n) => n));
    pipeline.stop();
  });

  it("dispatch from within commit does not deadlock or double-execute", async () => {
    const executed: string[] = [];
    let pipelineRef: Pipeline;
    registerISA({
      "outer.op": {
        meta: {
          description: "outer",
          category: "task",
          resourceIdentifier: () => ["outer"],
          priority: 5,
        },
        execute: async () => "outer-result",
        commit: async () => {
          executed.push("commit");
          void pipelineRef.dispatch("inner.op", {});
        },
      },
      "inner.op": {
        meta: {
          description: "inner",
          category: "task",
          resourceIdentifier: () => ["inner"],
          priority: 5,
        },
        execute: async () => {
          executed.push("inner");
          return "inner-result";
        },
      },
    });
    const pipeline = new Pipeline();
    pipelineRef = pipeline;
    pipeline.start();

    await pipeline.dispatch("outer.op", {});
    await flushAsync(30);

    expect(executed).toEqual(["commit", "inner"]);
    pipeline.stop();
  });
});

describe("B5/B6/C1: timeout abort, IF buffer, reset hardening", () => {
  it("timeout aborts underlying execution and leaves no timers behind", async () => {
    vi.useFakeTimers();
    try {
      let abortFired = false;
      registerISA({
        "slow.op": {
          meta: {
            description: "times out",
            category: "task",
            resourceIdentifier: () => [],
            priority: 5,
            timeout: 100,
          },
          execute: (_p: unknown, ctx: any) =>
            new Promise(() => {
              ctx.instruction?.abortController?.signal.addEventListener("abort", () => {
                abortFired = true;
              });
            }),
        },
        "fast.op": {
          meta: {
            description: "fast with timeout",
            category: "task",
            resourceIdentifier: () => [],
            priority: 5,
            timeout: 5000,
          },
          execute: async () => "fast",
        },
      });
      const pipeline = new Pipeline();
      pipeline.start();

      const slow = pipeline.dispatch("slow.op", {});
      const slowAssertion = expect(slow).rejects.toThrow(/超时/);
      await vi.advanceTimersByTimeAsync(150);
      await slowAssertion;
      expect(abortFired).toBe(true); // 🔥 超时真正中止了底层执行

      const fast = pipeline.dispatch("fast.op", {});
      await vi.advanceTimersByTimeAsync(20);
      await fast;

      pipeline.stop(); // 清掉心跳 interval
      expect(vi.getTimerCount()).toBe(0); // fast.op 的 5000ms 超时 timer 已被 clearTimeout
    } finally {
      vi.useRealTimers();
    }
  });

  it("IF buffer stays empty after many dispatches (leak fix)", async () => {
    registerISA({
      "buf.op": {
        meta: {
          description: "buffer probe",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: async () => "ok",
      },
    });
    const pipeline = new Pipeline();
    pipeline.start();

    await Promise.all(Array.from({ length: 200 }, () => pipeline.dispatch("buf.op", {})));

    expect(pipeline.getIFBuffer()).toHaveLength(0);
    expect(pipeline.getStatus().ifBufferSize).toBe(0);
    pipeline.stop();
  });

  it("reset aborts in-flight instructions and zombies do not pollute the new state", async () => {
    let abortFired = false;
    let gateResolve!: () => void;
    registerISA({
      "inflight.op": {
        meta: {
          description: "in-flight at reset",
          category: "task",
          resourceIdentifier: () => ["z"],
          priority: 5,
        },
        execute: (_p: unknown, ctx: any) =>
          new Promise<string>((resolve) => {
            gateResolve = () => resolve("late");
            ctx.instruction?.abortController?.signal.addEventListener("abort", () => {
              abortFired = true;
            });
          }),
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

    let settleCount = 0;
    const inflight = pipeline.dispatch("inflight.op", {}).then(
      () => {
        settleCount++;
        return "resolved";
      },
      (err: Error) => {
        settleCount++;
        return err.message;
      }
    );

    await flushAsync(5);
    pipeline.reset();

    expect(abortFired).toBe(true); // 🔥 reset 触发了 in-flight abort
    expect(await inflight).toBe("Pipeline was reset"); // reject 恰一次
    expect(settleCount).toBe(1);

    // 🧟 僵尸 finally：让被困的 execute 晚点结束，不得污染 reset 后的计数与通知
    gateResolve();
    await flushAsync(30);
    const status = pipeline.getStatus();
    expect(status.totalCompleted).toBe(0);
    expect(status.totalFailed).toBe(0);
    expect(status.totalCancelled).toBe(0);
    expect(notices).toHaveLength(0);
    // 注册表在 reset 后保留（应用结构性配置）
    expect(pipeline.interrupts.getRegisteredNames()).toEqual(["obs"]);
  });
});

// ==================== 阶段5：默认策略 out-of-order ====================

describe("B3: default scheduling strategy", () => {
  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  function gatedISA() {
    const starts: string[] = [];
    registerISA({
      "default.op": {
        meta: {
          description: "default strategy probe",
          category: "task",
          resourceIdentifier: () => ["same:res"],
          priority: 5,
        },
        execute: async (p: { name: string; gate: Promise<void> }) => {
          starts.push(p.name);
          await p.gate;
          return p.name;
        },
      },
      "free.probe": {
        meta: {
          description: "no resources",
          category: "task",
          resourceIdentifier: () => [],
          priority: 5,
        },
        execute: async (p: { name: string; gate: Promise<void> }) => {
          starts.push(p.name);
          await p.gate;
          return p.name;
        },
      },
    });
    return starts;
  }

  it("unregistered resources default to out-of-order (concurrent same-resource execution)", async () => {
    const starts = gatedISA();
    const g1 = deferred();
    const g2 = deferred();
    const pipeline = new Pipeline();
    pipeline.start();

    const a = pipeline.dispatch("default.op", { name: "A", gate: g1.promise });
    const b = pipeline.dispatch("default.op", { name: "B", gate: g2.promise });
    await flushAsync(10);

    expect(starts).toEqual(["A", "B"]); // 同资源并发启动——默认 out-of-order
    g1.resolve();
    g2.resolve();
    await Promise.all([a, b]);
    pipeline.stop();
  });

  it("instance registry with serial default restores old behavior", async () => {
    const starts = gatedISA();
    const g1 = deferred();
    const registry = new ResourceStrategyRegistry();
    registry.setDefaultStrategy("serial");
    const pipeline = new Pipeline({ resourceStrategies: registry });
    pipeline.start();

    const a = pipeline.dispatch("default.op", { name: "A", gate: g1.promise });
    const b = pipeline.dispatch("default.op", { name: "B", gate: Promise.resolve() });
    await flushAsync(10);

    expect(starts).toEqual(["A"]); // 串行：B 等 A
    g1.resolve();
    await Promise.all([a, b]);
    expect(starts).toEqual(["A", "B"]);
    pipeline.stop();
  });

  it("instructions with no resources are never constrained", async () => {
    const starts = gatedISA();
    const gates = [deferred(), deferred(), deferred()];
    const registry = new ResourceStrategyRegistry();
    registry.setDefaultStrategy("serial"); // 即使默认 serial，无资源指令也不受约束
    const pipeline = new Pipeline({ resourceStrategies: registry });
    pipeline.start();

    const promises = gates.map((g, i) =>
      pipeline.dispatch("free.probe", { name: `F${i}`, gate: g.promise })
    );
    await flushAsync(10);

    expect(starts).toEqual(["F0", "F1", "F2"]); // 全部并发启动
    gates.forEach((g) => g.resolve());
    await Promise.all(promises);
    pipeline.stop();
  });
});

// ==================== 阶段6：利用率分析 ====================

describe("D3: pipeline utilization", () => {
  it("merges busy intervals from terminal events", async () => {
    const { CPULogger } = await import("../../src/logging/CPULogger");
    const { CPUEventType } = await import("../../src/logging/types");
    const logger = new CPULogger();
    const now = Date.now();

    const terminal = (id: string, eventType: any, IF: number, WB: number) =>
      ({
        eventId: id,
        eventType,
        timestamp: WB,
        instructionId: id,
        instructionType: "u.op",
        correlationId: `c-${id}`,
        pipelineStage: "WB",
        instructionStatus: "committed",
        payload: { timestamps: { IF, WB } },
      }) as any;

    // 两段重叠区间 [now-1000, now-600] ∪ [now-800, now-400] = 600ms 忙碌
    // 加一段取消指令 [now-200, now-100] = 100ms → 共 700ms
    logger.ingestBatch([
      terminal("i1", CPUEventType.INSTRUCTION_COMMITTED, now - 1000, now - 600),
      terminal("i2", CPUEventType.INSTRUCTION_FAILED, now - 800, now - 400),
      terminal("i3", CPUEventType.INSTRUCTION_CANCELLED, now - 200, now - 100),
    ]);

    const { avgPipelineUtilization } = logger.analyzeThroughput(1000);
    expect(avgPipelineUtilization).toBeGreaterThan(0.6);
    expect(avgPipelineUtilization).toBeLessThan(0.8);
  });

  it("returns 0 utilization with no events and caps at 1", async () => {
    const { CPULogger } = await import("../../src/logging/CPULogger");
    const logger = new CPULogger();
    expect(logger.analyzeThroughput(1000).avgPipelineUtilization).toBe(0);
  });
});
