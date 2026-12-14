## Why

The decider's effort and tier cut points are seeded from a pi coding workload, not livespec's, and only an owner editing numbers by hand can move them. Every decision already records Jev's scores, so the scale can be recalibrated from livespec's own data. Tuning must keep each task at the level its criteria call for and never drift to one side over a long run: it recalibrates Jev's scale inside a band, lowers spending only when quality holds, and stays anchored to the seed.

## What Changes

- New tuning service in `@livespec/decider-system-one`. After each recorded session or effort decision it queues one step, off the decision path, and each step applies at most one change across these parameters: the effort cut set, the tier cut set and `lowerMargin`, per mode.
- What enters a window:
  - Windows hold Jev's answered scores only, from every role, per mode: the latest 500 samples, and tuning starts at 100.
  - Effort samples are taken once per (session, phase segment), preferring the first milestone score of main and Shaping sessions.
  - Decisions without a score never enter.
- When a parameter changes:
  - A change happens only when the realised mix leaves a ±5-point band around the target mix. The new value is the position rule of `decider-rules`.
  - A raising change applies at once. A lowering change needs two consecutive out-of-band windows and a quality guard: first-attempt green and fix rounds per builder effort and tier, and the share of creation efforts raised at the next milestone. A lowering is reverted when that quality turns worse.
  - Cooldown is 100 samples per parameter. Each cut is anchored within seed ± 0.75; at the bound, tuning stops for that parameter and records a drift warning.
- `lowerMargin` rises by 0.05, up to 0.3, when flip-flops (A→B→A across three consecutive milestones of one session) exceed 10%. A rise is reverted when the share does not fall.
- Settings and history:
  - Target mixes per mode, as data: effort 10/30/40/20, tier from `MODE_TARGETS`. A tuning policy holds the numbers, also as data. Both are seeded and never overwritten by seeding.
  - Every change is recorded (parameter, from, to, cause, instant, the metrics at the time, one display line), together with undo, owner edits recorded with cause `user`, and app event `decider.tuned`. Reads: the history and an overview, each in one call.
- **Recorded decisions** (`decider-system-one`):
  - From: a session or effort record does not say which mode, which role or which milestone kind it belongs to.
  - To: a session or effort record keeps the project mode; a session record keeps the request's `role`; an effort record keeps its milestone kind.
  - Reason: windows are read per mode in one query, the effort window samples per phase segment, and the overview shows the mix per role.
  - Impact: additive, three nullable columns; no scenario changes.
- **Unit rounds** (`usage-metrics`):
  - From: builder rates per model and tier.
  - To: also per builder effort and per builder tier, each of these groups with its unit count, findings per unit review and mean cost per unit.
  - Reason: the quality guard compares levels.
  - Impact: additive.
- **App event catalog** (`domain-contracts`): adds `decider.tuned`.

## Capabilities

### New Capabilities
- `decider-tuning`: bounded automatic tuning of the stored effort cut points, tier cut points and `lowerMargin` from recorded decisions. Covers windows, sampling, band, cost asymmetry, quality guard, anchor, cooldown, revert, undo, owner edits, target mixes, policy, history, the event and the reads.

### Modified Capabilities
- `decider-system-one`: *Recorded decisions and events* keeps the project mode, the session role and the effort milestone kind.
- `usage-metrics`: *Unit rounds* also reports per builder effort and per builder tier, each of these groups with its unit count, findings per unit review and mean cost per unit.
- `domain-contracts`: *App event catalog* adds `decider.tuned`.

## Impact

- `packages/decider-system-one`:
  - new `domain/tuning/` (pure) and `server/tuning*.ts`;
  - new store tables in migration set `deciders`: targets, policy, tuning state, tuning history;
  - new record columns `mode`, `role` and `milestone_kind`;
  - a `QualitySignals` port with an in-memory fake.
- `packages/decider`: exports its position helpers (`quantileAt`, frontier cut) for reuse; no behaviour change.
- `packages/usage`: per-effort builder rates and unit counts.
- `packages/contracts`: app event `decider.tuned`.
- `apps/web` composition root:
  - binds the tuning service;
  - subscribes it to `decider.decided`;
  - adapts `UsageReports` to `QualitySignals`;
  - seeds at app start.
- Shown metrics that differ from the brainstorm because of the data available: stuck count per span (not per tier), cache loss per model (not per effort and tier), and no user overrides (no module records them yet).
- Out of scope: the settings screens (#58), the work brief at session creation (#171), the rules fallback's own window (`decider-rules`) and System One timeouts.
