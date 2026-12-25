import { describe, expect, test } from "bun:test";
import { callsCargo, cargoRuns, writeThenExec } from "./executable-scan";

describe("writeThenExec", () => {
  test.each([
    ["a script the test spawns", "await chmod(script, 0o755);\nBun.spawn([script]);", [1]],
    [
      "a git hook",
      'writeFileSync(join(hooks, "pre-commit"), "");\nchmodSync(join(hooks, "pre-commit"), 0o755);',
      [2],
    ],
    ["a written file with an executable mode", 'writeFileSync(path, "", { mode: 0o755 });', [1]],
    ["a file Bun wrote", 'await Bun.write(path, "");\nawait chmod(path, 0o755);', [2]],
    ["a chmod command", 'Bun.spawnSync(["chmod", "+x", path]);', [1]],
    ["a chmod command with an octal mode", 'Bun.spawnSync(["chmod", "755", path]);', [1]],
    [
      "a chmod command with a path and a flag",
      'Bun.spawnSync(["/bin/chmod", "-R", "u+rwx", path]);',
      [1],
    ],
    ["a chmod shell command", "await Bun.$`chmod +x ${path}`;", [1]],
    ["a file that is not executable", 'await writeFile(f, "");\nawait chmod(f, 0o600);', []],
    ["a folder whose access is restored", "chmodSync(folder, 0o755);", []],
    [
      "a folder that a later command gets as an argument",
      'await chmod(home(), 0o755);\nBun.spawnSync(["/bin/chmod", "-N", join(home(), "x")]);',
      [],
    ],
    [
      "a folder named like a file that another function writes",
      'async function file(path) {\n  await writeFile(at(path), "");\n}\nasync function reopen(path) {\n  await chmod(at(path), 0o755);\n}',
      [],
    ],
    [
      "an executable that another program replaces",
      "chmodSync(f, 0o755);\nBun.spawn([other]);",
      [],
    ],
    ["a chmod command that adds no execute bit", "await Bun.$`chmod -R u+w ${root}`;", []],
    ["a chmod command without an execute bit", 'Bun.spawnSync(["chmod", "644", path]);', []],
    ["a mention in a comment", '// Bun.spawnSync(["chmod", "+x", path])', []],
  ])("%s", (_name, source, lines) => {
    expect(writeThenExec("a.test.ts", source)).toEqual(lines);
  });
});

describe("cargoRuns", () => {
  test.each([
    ["cargo as the program", 'Bun.spawn(["cargo", "metadata"]);', [1]],
    ["cargo through a local helper", 'await run(["cargo", "metadata"], dir);', [1]],
    ["a cargo shell command", "await Bun.$`cargo metadata`;", [1]],
    [
      "a cargo command picked by its prefix",
      'cmds.filter((c) => c.startsWith("cargo clippy"));',
      [1],
    ],
    ["a script that runs cargo", 'const SCRIPT = join(ROOT, "scripts/release.sh");', [1]],
    ["a fake cargo named by its path", 'run([join(FAKES, "cargo"), "metadata"], ROOT);', []],
    ["an expected command", 'expect(cmds).toEqual(["cargo fmt --all"]);', []],
    ["an expected argument list", 'expect(argv).toEqual(["cargo", "fmt"]);', []],
    ["the name of a script in an assertion", 'expect(text).toContain("scripts/release.sh");', []],
    ["a script that does not run cargo", 'Bun.spawn(["scripts/other.sh"]);', []],
    ["a mention in a comment", '// Bun.spawn(["cargo", "metadata"])', []],
  ])("%s", (_name, source, lines) => {
    expect(cargoRuns(source, ["scripts/release.sh"])).toEqual(lines);
  });
});

test("callsCargo ignores a comment", () => {
  expect(callsCargo("x=$(cargo metadata)\n")).toBe(true);
  expect(callsCargo("# cargo metadata\necho x\n")).toBe(false);
});
