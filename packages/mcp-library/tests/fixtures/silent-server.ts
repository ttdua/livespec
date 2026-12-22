import { writeFileSync } from "node:fs";

// Never answers; ignores SIGTERM and stdin EOF so only SIGKILL ends it.
const pidFile = process.env.FIXTURE_PID_FILE;
if (pidFile !== undefined && pidFile !== "") writeFileSync(pidFile, String(process.pid));
process.on("SIGTERM", () => {});
process.stdin.on("data", () => {});
process.stdin.on("end", () => {});
setInterval(() => {}, 1000);
