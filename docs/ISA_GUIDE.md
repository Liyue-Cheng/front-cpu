## ISA Guide

ISA (Instruction Set Architecture) defines instruction types and how to execute them.

### Minimal Example

```ts
const ISA = {
  "task.complete": {
    meta: {
      description: "Complete a task",
      category: "task",
      resourceIdentifier: (payload) => [`task:${payload.id}`],
      priority: 7,
      timeout: 10000,
    },
    request: {
      method: "POST",
      url: (payload) => `/tasks/${payload.id}/completion`,
      body: () => ({}),
    },
    commit: async (result, payload) => {
      // update state/store here
    },
  },
};
```

### Read/Write Resource Access

To enable read‑shared / write‑exclusive scheduling, return access objects:

```ts
resourceIdentifier: (payload) => [
  { id: `doc:${payload.id}`, mode: "read" },
]
```

Supported modes:

- `read`: allow concurrent reads
- `write`: exclusive access

### Scheduling Strategy Overrides

You can override strategy at instruction level:

```ts
meta: {
  schedulingStrategy: "latest",
}
```

Resource‑level strategies are configured via:

```ts
registerResourceStrategies([{ pattern: "search:*", strategy: "latest" }]);
```





