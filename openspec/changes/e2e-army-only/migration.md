# Migration of the Playwright checks

One row per `test(` declaration of the old files.

| Old file | Old title | New file and title, or covering journey | Assertions compared |
|---|---|---|---|
| `tests/e2e/theme.e2e.ts` | dark tokens | `tests/e2e/theme.check.ts`: dark tokens | Body background equals the `--background` probe in the dark scheme. |
| `tests/e2e/theme.e2e.ts` | light tokens | `tests/e2e/theme.check.ts`: light tokens | Body background equals the probe in the light scheme; it differs from the dark body background (negative: both values are colours read by the same probe, and "dark tokens" shows the dark one is the dark token). |
