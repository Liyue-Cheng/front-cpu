## Public API

Core entry:

```ts
import { Pipeline, registerISA, setHttpClient, setCorrelationIdGenerator } from "front-cpu";
```

Debug entry (optional):

```ts
import { cpuConsole, cpuLogger, cpuDebugger } from "front-cpu/debug";
```

### Pipeline

- `new Pipeline(config)`
- `pipeline.start() / stop() / reset()`
- `pipeline.dispatch(type, payload, source?, options?)`
- `pipeline.flush(tags)`
- `pipeline.getStatus()`

### ISA

- `registerISA(isaDefinition)`
- `clearISA()`

### Scheduling

- `registerResourceStrategy(config)`
- `registerResourceStrategies(configs)`
- `setDefaultSchedulingStrategy(strategy)`

### Cancellation

- `cancelInstruction(instruction, reason, stage)`
- `cancelInstructions(instructions, reason, stage)`

For complete type details, see `src/index.ts` exports.





