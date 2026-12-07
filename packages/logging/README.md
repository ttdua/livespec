# @livespec/logging

Local file logger adapter for livespec. Writes JSON lines to `<data dir>/logs/livespec.log`,
rotates by size, and never throws to the caller.

## API

```ts
import { join } from "node:path";
import { systemClock } from "@livespec/contracts/system";
import { createFileLogger } from "@livespec/logging";

const dataDir = "/home/user/.livespec";
const logger = createFileLogger({
  dir: join(dataDir, "logs"),
  level: "info",
  clock: systemClock,
  onError: (error) => console.error(error),
});
logger.info("opened", { path: "/x" });
logger.close();
```

| Option     | Default  | Meaning                                                                   |
| ---------- | -------- | ------------------------------------------------------------------------- |
| `dir`      | required | Logs directory, created with mode `0700` if missing                       |
| `level`    | required | Entries below this level are dropped                                      |
| `clock`    | required | Source of the `time` field                                                |
| `maxBytes` | 10 MiB   | Size of `livespec.log` before rotation; must be `>= 1`, else `RangeError` |
| `maxFiles` | 5        | Rotated files kept (`livespec.1.log` … `livespec.5.log`); must be `>= 1`  |
| `onError`  | none     | Called on each failed write or rotation; a throwing callback is swallowed |

## Line format

One JSON object per line holding child fields, call fields and the core keys `time`, `level`,
`msg`. Core keys win: a field named `time`, `level` or `msg` is overwritten by the entry's own value. `Error` values become `{ name, message, stack }`; values that cannot be
serialized become `"[unserializable]"`.

## Files

The directory is `0700`; every file is `0600`, since lines may hold paths and ids.
Rotation renames `livespec.log` to `livespec.1.log`, shifts older files up and deletes the oldest.
An entry larger than `maxBytes` is written alone.
