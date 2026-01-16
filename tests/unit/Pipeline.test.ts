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

describe("Pipeline", () => {
  beforeEach(() => {
    // Setup
    clearISA();
    setCorrelationIdGenerator({
      generate: () => `test-${Date.now()}-${Math.random()}`,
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
});
























