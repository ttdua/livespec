// Local pre-commit step: runs the svelte-coding-standards structure check on apps/web.
// Not part of `task check` or CI because the skill lives outside the repo.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const checker = join(
  homedir(),
  ".agents/skills/svelte-coding-standards/scripts/check-structure.ts",
);
if (!existsSync(checker)) {
  process.stdout.write("check-structure.ts not found; skipping\n");
} else {
  const run = Bun.spawnSync(["bun", checker, "apps/web"], { stdout: "pipe", stderr: "pipe" });
  const output = run.stdout.toString() + run.stderr.toString();
  const vendored = "src/lib/shared/components/ui/";
  const findings = output
    .split("\n")
    .filter((line) => /\bR\d+\b/.test(line))
    .filter((line) => !(/\bR4\b/.test(line) && line.includes(vendored)));

  if (findings.length > 0) {
    process.stderr.write(`${findings.join("\n")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write("web structure ok\n");
  }
}
