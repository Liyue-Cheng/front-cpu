/**
 * Throughput Benchmark
 *
 * Measures how many instructions can be processed per second
 */

import { describe, bench } from "vitest";
import { Pipeline, setCorrelationIdGenerator, registerISA } from "../src";

// Setup
const correlationIdGenerator = {
  generate: () => `bench-${Date.now()}-${Math.random()}`,
};

const BenchISA = {
  "bench.noop": {
    meta: {
      description: "No-op instruction",
      category: "debug" as const,
      resourceIdentifier: (payload: any) => [`bench:${payload.id}`],
      priority: 5,
    },
    execute: async () => ({ success: true }),
  },
  "bench.fast": {
    meta: {
      description: "Fast instruction (1ms)",
      category: "debug" as const,
      resourceIdentifier: (payload: any) => [`fast:${payload.id}`],
      priority: 5,
    },
    execute: async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return { success: true };
    },
  },
};

setCorrelationIdGenerator(correlationIdGenerator);
registerISA(BenchISA);

describe("Throughput Benchmarks", () => {
  bench("Sequential execution - 100 no-op instructions", async () => {
    const pipeline = new Pipeline({ maxConcurrency: 1 });
    pipeline.start();

    const promises = [];
    for (let i = 0; i < 100; i++) {
      promises.push(pipeline.dispatch("bench.noop", { id: i }));
    }
    await Promise.all(promises);

    pipeline.stop();
  });

  bench("Parallel execution - 100 no-op instructions", async () => {
    const pipeline = new Pipeline({ maxConcurrency: 10 });
    pipeline.start();

    const promises = [];
    for (let i = 0; i < 100; i++) {
      promises.push(pipeline.dispatch("bench.noop", { id: i }));
    }
    await Promise.all(promises);

    pipeline.stop();
  });

  bench("Sequential execution - 50 fast instructions", async () => {
    const pipeline = new Pipeline({ maxConcurrency: 1 });
    pipeline.start();

    const promises = [];
    for (let i = 0; i < 50; i++) {
      promises.push(pipeline.dispatch("bench.fast", { id: i }));
    }
    await Promise.all(promises);

    pipeline.stop();
  });

  bench("Parallel execution - 50 fast instructions", async () => {
    const pipeline = new Pipeline({ maxConcurrency: 10 });
    pipeline.start();

    const promises = [];
    for (let i = 0; i < 50; i++) {
      promises.push(pipeline.dispatch("bench.fast", { id: i }));
    }
    await Promise.all(promises);

    pipeline.stop();
  });
});
