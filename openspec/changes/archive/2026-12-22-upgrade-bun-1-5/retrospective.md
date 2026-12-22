# Retrospective

**Wins**
- Trials on temporary copies before planning found the cause of the unstable web tests, the `node_modules` rewrite by `svelte-check --tsgo` and the `.env` behaviour change. The plan could name fixes instead of investigations.
- The regression test for #225 was shown to fail on Bun 1.4.5 before the workaround was removed.

**Misses**
- The plan did not foresee that the adapter's default source map strips names from ahead-of-time stacks. The Rustrak comparison found it.
- Compiling ahead of time silently disabled the guard that keeps dev fixtures out of the binary: it searched for function names that no longer survive. Only the whole-branch review noticed.

**Plan deviations**
- `sourcemap: "none"` and `autoloadBunfig: false` were added to the build options; `web:sync` checks one more file. All are recorded in `apply.md`.

**Surprises**
- An ahead-of-time binary runs no `bunfig.toml` preload even with `autoloadBunfig: true`. The new test therefore guards the JIT fallback.
- `none` and `linked` source maps give the same size and the same stacks.

**Promote candidates**
- A guard that searches build output for forbidden names needs a positive control in the same search.
