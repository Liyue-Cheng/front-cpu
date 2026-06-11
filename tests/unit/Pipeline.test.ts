/**
 * Pipeline Unit Tests
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  Pipeline,
  setCorrelationIdGenerator,
  registerISA,
  clearISA,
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

const noopLogger = {
  getQuickStats: () => ({
    totalCompleted: 0,
    totalFailed: 0,
    totalCancelled: 0,
  }),
};

describe("Pipeline", () => {
  beforeEach(() => {
    // Setup
    clearISA();
    setCorrelationIdGenerator({
      generate: () => `test-${Date.now()}-${Math.random()}`,
    });
    setLoggingProvider({
      cpuEventCollector: noopEventCollector,
      cpuConsole: noopConsole,
      cpuLogger: noopLogger,
      captureCallSource: () => undefined,
    });
  });

  describe("Basic Operations", () => {
    it("should start and stop", () => {
      const pipeline = new Pipeline();

      pipeline.start();
      expect(pipeline.getStatus().ifBufferSize).toBe(0);

      pipeline.stop();
    });

    it("should reject dispatch when not running", async () => {
      const pipeline = new Pipeline();

      await expect(pipeline.dispatch("test.instruction", {})).rejects.toThrow(
        "Pipeline is not running"
      );
    });

    it("should reset pipeline", () => {
      const pipeline = new Pipeline();
      pipeline.start();
      pipeline.reset();

      const status = pipeline.getStatus();
      expect(status.totalCompleted).toBe(0);
      expect(status.totalFailed).toBe(0);
    });
  });

  describe("Instruction Execution", () => {
    it("should execute simple instruction", async () => {
      registerISA({
        "test.simple": {
          meta: {
            description: "Simple test",
            category: "debug",
            resourceIdentifier: () => ["test"],
            priority: 5,
          },
          execute: async (payload) => ({ result: payload.data }),
        },
      });

      const pipeline = new Pipeline();
      pipeline.start();

      const result = await pipeline.dispatch("test.simple", { data: "hello" });
      expect(result.result).toBe("hello");

      pipeline.stop();
    });

    it("should handle instruction failure", async () => {
      registerISA({
        "test.fail": {
          meta: {
            description: "Fail test",
            category: "debug",
            resourceIdentifier: () => ["test"],
            priority: 5,
          },
          execute: async () => {
            throw new Error("Test error");
          },
        },
      });

      const pipeline = new Pipeline();
      pipeline.start();

      await expect(pipeline.dispatch("test.fail", {})).rejects.toThrow(
        "Test error"
      );

      pipeline.stop();
    });

    it("should execute multiple instructions in parallel", async () => {
      registerISA({
        "test.parallel": {
          meta: {
            description: "Parallel test",
            category: "debug",
            resourceIdentifier: (payload) => [`test:${payload.id}`],
            priority: 5,
          },
          execute: async (payload) => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            return { id: payload.id };
          },
        },
      });

      const pipeline = new Pipeline({ maxConcurrency: 10 });
      pipeline.start();

      const start = Date.now();
      await Promise.all([
        pipeline.dispatch("test.parallel", { id: 1 }),
        pipeline.dispatch("test.parallel", { id: 2 }),
        pipeline.dispatch("test.parallel", { id: 3 }),
      ]);
      const duration = Date.now() - start;

      // Should complete in ~10ms (parallel), not ~30ms (sequential)
      expect(duration).toBeLessThan(50);

      pipeline.stop();
    });
  });

  describe("Resource Conflict Detection", () => {
    it("should detect and handle resource conflicts", async () => {
      registerISA({
        "test.conflict": {
          meta: {
            description: "Conflict test",
            category: "debug",
            resourceIdentifier: () => ["shared"],
            priority: 5,
            // v0.2.0 起默认策略为 out-of-order（与 README 对齐），
            // 本用例测试的是冲突检测本身，显式声明 serial
            schedulingStrategy: "serial",
          },
          execute: async (payload) => {
            await new Promise((resolve) => setTimeout(resolve, payload.delay));
            return { order: payload.order };
          },
        },
      });

      const pipeline = new Pipeline();
      pipeline.start();

      const results: number[] = [];

      // Both instructions use the same resource, should execute sequentially
      pipeline
        .dispatch("test.conflict", { order: 1, delay: 20 })
        .then((r) => results.push(r.order));
      pipeline
        .dispatch("test.conflict", { order: 2, delay: 10 })
        .then((r) => results.push(r.order));

      await new Promise((resolve) => setTimeout(resolve, 100));

      // Should complete in order despite second having shorter delay
      expect(results).toEqual([1, 2]);

      pipeline.stop();
    });
  });

  describe("Status Tracking", () => {
    it("should track pipeline status", async () => {
      registerISA({
        "test.track": {
          meta: {
            description: "Track test",
            category: "debug",
            resourceIdentifier: (payload) => [`track:${payload.id}`],
            priority: 5,
          },
          execute: async () => {
            await new Promise((resolve) => setTimeout(resolve, 50));
            return { success: true };
          },
        },
      });

      const pipeline = new Pipeline();
      pipeline.start();

      // Dispatch multiple instructions
      const promises = [];
      for (let i = 0; i < 5; i++) {
        promises.push(pipeline.dispatch("test.track", { id: i }));
      }

      // Check status while executing
      await new Promise((resolve) => setTimeout(resolve, 10));
      const status = pipeline.getStatus();
      expect(status.schActiveSize).toBeGreaterThan(0);

      await Promise.all(promises);
      pipeline.stop();

      const finalStatus = pipeline.getStatus();
      expect(finalStatus.totalCompleted).toBe(5);
    });
  });

  describe("Call Source", () => {
    it("should prefer injected callSource and skip runtime capture", async () => {
      registerISA({
        "test.source": {
          meta: {
            description: "Source test",
            category: "debug",
            resourceIdentifier: () => ["source"],
            priority: 5,
          },
          execute: async () => ({ ok: true }),
        },
      });

      let runtimeCaptureCalls = 0;
      let capturedFile = "";
      const injectedSource = {
        file: "src/views/Injected.ts",
        line: 100,
        column: 10,
        raw: "compile-time",
      };

      setLoggingProvider({
        cpuEventCollector: {
          ...noopEventCollector,
          onInstructionCreated: (instruction) => {
            capturedFile = instruction.context.callSource?.file || "";
          },
        },
        captureCallSource: () => {
          runtimeCaptureCalls++;
          return {
            file: "runtime/fallback.ts",
            line: 1,
            column: 1,
            raw: "runtime",
          };
        },
      });

      const pipeline = new Pipeline();
      pipeline.start();
      await pipeline.dispatch("test.source", {}, "user", { callSource: injectedSource });
      pipeline.stop();

      expect(runtimeCaptureCalls).toBe(0);
      expect(capturedFile).toBe("src/views/Injected.ts");
    });

    it("should fallback to runtime capture when callSource is not injected", async () => {
      registerISA({
        "test.source.fallback": {
          meta: {
            description: "Source fallback test",
            category: "debug",
            resourceIdentifier: () => ["source-fallback"],
            priority: 5,
          },
          execute: async () => ({ ok: true }),
        },
      });

      let runtimeCaptureCalls = 0;
      let capturedFile = "";

      setLoggingProvider({
        cpuEventCollector: {
          ...noopEventCollector,
          onInstructionCreated: (instruction) => {
            capturedFile = instruction.context.callSource?.file || "";
          },
        },
        captureCallSource: () => {
          runtimeCaptureCalls++;
          return {
            file: "runtime/fallback.ts",
            line: 2,
            column: 3,
            raw: "runtime",
          };
        },
      });

      const pipeline = new Pipeline();
      pipeline.start();
      await pipeline.dispatch("test.source.fallback", {});
      pipeline.stop();

      expect(runtimeCaptureCalls).toBe(1);
      expect(capturedFile).toBe("runtime/fallback.ts");
    });
  });
});
























