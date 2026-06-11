## 0.2.0

### Breaking / behavior changes

- **Default scheduling strategy is now `out-of-order`** (was silently `serial`,
  contradicting the README). Migration: `setDefaultSchedulingStrategy('serial')`.
- `PipelineStatus.ifBufferSize` is now always 0: the IF buffer had no consumer
  and leaked every dispatched instruction permanently.

### Added

- **Interrupt system**: `pipeline.interrupts.register()/raise()`, per-instruction
  `CompletionNotice` delivery, optional `EchoSuppressor` for ISR-side echo
  deduplication, interrupt logging (collector/logger/console) wired to the
  previously unused INTERRUPT_* event types.
- **Per-pipeline dependency injection**: `PipelineConfig.isa / resourceStrategies /
  correlationIdGenerator / httpClient / logging` — instance-first, global-fallback;
  all existing global APIs keep working as global defaults.
- `CPULogger.analyzeInterrupts()`.

### Fixed

- Promise resolver leak when RES/WB threw (dispatch promise hung forever,
  resource locks never released).
- Commit failures were counted as committed and resolved the dispatch promise.
- `latest` strategy cancelled old instructions from inside the conflict-check
  (side effect in a predicate; skipped entirely when concurrency-saturated) —
  cancellation now happens at issue time.
- Flushed pending instructions could hang forever if their resource stayed busy —
  they are now settled immediately.
- `reset()` now aborts in-flight instructions; their zombie completions no longer
  pollute post-reset counters/notifications (generation guard).
- Instruction timeout now aborts the underlying execution (previously the zombie
  kept running while its locks were already released, breaking serial semantics)
  and its timer is cleared on completion.
- `resourceIdentifier` is called exactly once per instruction and cached —
  impure implementations can no longer leak resource locks.
- Scheduler tick is single-pass O(n) (was O(n^2) rescan); completed instructions
  trigger immediate rescheduling (the 16ms tick is now only a fallback heartbeat).
- Double-execution window for instructions with async `validate` closed
  (claimed-set guard); cancelled instructions can no longer be finalized twice.
- `front-cpu/debug` no longer crashes in non-browser environments (localStorage
  guard); event batches lost on dynamic-import failure are now logged.
- Error cause chain preserved when both instruction error and execution error exist.

## 0.1.0

- Add debug entry `front-cpu/debug` for observability tools
- Add read/write scheduling strategy and resource access modes
- Add bundle size checker script (`pnpm size:bundle`)
- Refactor playground ISA definitions into `playground/isa`





