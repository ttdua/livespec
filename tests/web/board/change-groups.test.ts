import { expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import { changeGroups } from "../../../apps/web/src/lib/features/board/domain/change-groups.ts";
import { statusLine } from "../../../apps/web/src/lib/features/board/domain/status-line.ts";
import { changeRow } from "./support.ts";

const none = new Map<ChangeId, readonly number[]>();
const labels = (rows: Parameters<typeof changeGroups>[0]) =>
  changeGroups(rows, none).map((g) => g.label);

test("Groups in flow order", () => {
  const groups = changeGroups(
    [
      changeRow("merged-one", { stage: "closed", outcome: "merged" }, "done"),
      changeRow("b", { stage: "started", kind: "build" }, "running"),
      changeRow("d", { stage: "started", kind: "specify" }, "running"),
      changeRow("n", { stage: "not-started" }, "ready", [{ code: "ready" }]),
    ],
    none,
  );
  expect(groups.map((g) => g.label)).toEqual(["Not started", "Define", "Build", "Closed"]);
  expect(groups.map((g) => g.rows.length)).toEqual([1, 1, 1, 1]);
});

test("A change without a spec delta stays in its phase group", () => {
  expect(labels([changeRow("x", { stage: "started", kind: "build" }, "running")])).toEqual([
    "Build",
  ]);
});

test("Empty groups are hidden", () => {
  expect(
    labels([
      changeRow("a", { stage: "started", kind: "specify" }, "running"),
      changeRow("b", { stage: "started", kind: "build" }, "running"),
    ]),
  ).toEqual(["Define", "Build"]);
});

test("a flow without review has no Review group", () => {
  const out = labels([
    changeRow("a", { stage: "started", kind: "build" }, "running"),
    changeRow("b", { stage: "started", kind: "ship" }, "running"),
  ]);
  expect(out).toEqual(["Build", "Ship"]);
});

test("Closed is folded", () => {
  const groups = changeGroups(
    [
      changeRow("old-cache", { stage: "closed", outcome: "merged" }, "done"),
      changeRow("a", { stage: "started", kind: "plan" }, "running"),
      changeRow("n", { stage: "not-started" }, "ready", [{ code: "ready" }]),
    ],
    none,
  );
  expect(groups.filter((g) => g.folded).map((g) => g.label)).toEqual(["Closed"]);
});

test("Shipped and abandoned are told apart", () => {
  const [closed] = changeGroups(
    [
      changeRow("old-cache", { stage: "closed", outcome: "merged" }, "done"),
      changeRow("dead-end", { stage: "closed", outcome: "abandoned" }, "abandoned"),
    ],
    none,
  );
  const outcomes = Object.fromEntries((closed?.rows ?? []).map((r) => [r.name, r.outcome]));
  expect(outcomes).toEqual({ "old-cache": "Shipped", "dead-end": "Abandoned" });
  expect(closed?.rows.every((r) => r.actions.length === 0)).toBe(true);
});

test("Blocked change offers no Start", () => {
  const [group] = changeGroups(
    [
      changeRow("per-ip-cap", { stage: "started", kind: "build" }, "running"),
      changeRow(
        "audit-log",
        { stage: "not-started" },
        "blocked",
        [{ code: "dependency-not-merged", changeId: idOf("change", "per-ip-cap") }],
        { dependsOn: ["per-ip-cap"] },
      ),
    ],
    none,
  );
  expect(group?.rows[0]?.actions).toEqual([]);
  expect(group?.rows[0]?.status).toBe("blocked");
});

test("ready offers start", () => {
  const [group] = changeGroups(
    [changeRow("n", { stage: "not-started" }, "ready", [{ code: "ready" }])],
    none,
  );
  expect(group?.rows[0]?.actions).toEqual(["start"]);
});

test("started, not paused offers pause whatever its status", () => {
  const groups = changeGroups(
    [
      changeRow("run", { stage: "started", kind: "build" }, "running"),
      changeRow("wait", { stage: "started", kind: "build" }, "waiting-for-you", [
        { code: "open-request", detail: "Define gate to review" },
      ]),
    ],
    none,
  );
  const rows = groups.flatMap((g) => g.rows);
  expect(rows.map((r) => r.actions)).toEqual([["pause"], ["pause"]]);
  expect(rows.find((r) => r.name === "wait")?.waiting).toBe(true);
});

test("paused, not-started, closed offer no pause", () => {
  const rows = changeGroups(
    [
      changeRow("p", { stage: "started", kind: "build", paused: true }, "paused", [
        { code: "paused" },
      ]),
      changeRow("n", { stage: "not-started" }, "blocked", [{ code: "system-problem" }]),
      changeRow("c", { stage: "closed", outcome: "merged" }, "done"),
    ],
    none,
  ).flatMap((g) => g.rows);
  expect(rows.flatMap((r) => r.actions)).toEqual([]);
});

test("issues of the change become #n refs", () => {
  const [group] = changeGroups(
    [changeRow("auth", { stage: "started", kind: "build" }, "running")],
    new Map([[idOf("change", "auth"), [9, 15]]]),
  );
  expect(group?.rows[0]?.refs).toEqual(["#9", "#15"]);
});

test("blocked reason names the dependency", () => {
  const rows = changeGroups(
    [
      changeRow("per-ip-cap", { stage: "started", kind: "build" }, "running"),
      changeRow("a", { stage: "not-started" }, "blocked", [
        { code: "dependency-not-merged", changeId: idOf("change", "per-ip-cap") },
      ]),
      changeRow("b", { stage: "not-started" }, "blocked", [
        { code: "dependency-abandoned", changeId: idOf("change", "per-ip-cap") },
      ]),
    ],
    none,
  ).flatMap((g) => g.rows);
  expect(rows.find((r) => r.name === "a")?.reasons).toEqual(["waits for per-ip-cap"]);
  expect(rows.find((r) => r.name === "b")?.reasons).toEqual(["depends on abandoned per-ip-cap"]);
});

test("statusLine lists every reason: detail, else the code in words", () => {
  expect(
    statusLine([
      { code: "open-request", detail: "Define gate to review" },
      { code: "paused" },
      { code: "external-wait", detail: "CI running" },
      { code: "main-session-missing" },
      { code: "in-progress" },
    ]),
  ).toEqual([
    "Define gate to review",
    "paused",
    "CI running",
    "main session missing",
    "in progress",
  ]);
});
