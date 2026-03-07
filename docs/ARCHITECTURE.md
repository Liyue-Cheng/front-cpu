## Architecture Overview

FrontCPU models frontend instruction execution as a five‑stage pipeline:

- IF (Instruction Fetch): assign ID and start tracking
- SCH (Scheduler): resolve resource conflicts and issue instructions
- EX (Execute): run request or custom logic
- RES (Response): normalize results and errors
- WB (Write Back): commit results, release resources

Scheduling focuses on two axes:

- Global concurrency (`maxConcurrency`)
- Resource conflicts based on `resourceIdentifier`

Supported strategies:

- `out-of-order`: allow concurrent execution
- `serial`: enforce strict ordering
- `latest`: cancel older ones, keep newest
- `read-write`: read shared, write exclusive

Observability is optional. The core entry does not load logging by default.
Use the debug entry to enable:

```ts
import "front-cpu/debug";
```





