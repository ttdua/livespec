import { describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok, type Logger } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";
import { workBrief } from "@livespec/decider";
import { DEFAULT_PROJECT_SETTINGS, type Project } from "@livespec/projects";
import { recordingLogger } from "@livespec/session-pool/testing";
import type { ShapingDetail } from "@livespec/shapings";
import {
  shapingContextText,
  shapingSessionSource,
} from "../../../apps/web/src/lib/server/composition/shaping-session-request.ts";

const PROJECT = idOf("project", "p1");
const SHAPING = idOf("shaping", "s1");

const project: Project = {
  id: PROJECT,
  repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
  integrationBranch: "trunk",
  clonePath: "/home/u/ls_projects/acme/api",
  createdAt: new Date(0),
  settings: {
    version: 1,
    value: {
      ...DEFAULT_PROJECT_SETTINGS,
      connection: "conn-1",
      orchestratorModel: { agentId: idOf("agent", "a"), modelId: "m" },
    },
  },
};

const detail = (over: Partial<ShapingDetail> = {}): ShapingDetail => ({
  id: SHAPING,
  projectId: PROJECT,
  title: "Rate limits",
  openedAt: new Date(0),
  updatedAt: new Date(0),
  pin: { packId: "agent-skills", versionId: "v1", number: 1 },
  round: 1,
  state: { stage: "active", activatedAt: new Date(0) },
  version: 1,
  sources: [
    {
      kind: "issue",
      number: 12,
      version: "v1",
      title: "Per-IP cap",
      content: "Limit requests per IP",
      tags: ["backend"],
    },
    { kind: "message", messageId: "m-7", version: "v1", tags: ["backend", "data"] },
  ],
  related: [{ number: 9, title: "Old cap", state: "closed", reason: "same endpoint" }],
  findings: [],
  status: "investigating",
  ...over,
});

function sourceFor(
  found: ShapingDetail | undefined,
  projectFails = false,
  logger: Logger = noopLogger,
) {
  return shapingSessionSource({
    shapings: {
      get: async () =>
        found === undefined ? err(domainError("shaping-not-found", "no shaping")) : ok(found),
    },
    projects: {
      get: async () =>
        projectFails ? err(domainError("project-not-found", "no project")) : ok(project),
    },
    logger,
  });
}

describe("shapingSessionSource", () => {
  test("request from an active Shaping", async () => {
    const out = await sourceFor(detail()).read(SHAPING, 2);
    const { brief, ...rest } = out?.request ?? {};
    expect(brief?.kind).toBe("shaping");
    expect(rest).toEqual({
      projectId: PROJECT,
      subject: { kind: "shaping", id: SHAPING },
      role: "shaping",
      cwd: project.clonePath,
      work: { kind: "shaping", sourceTags: ["backend", "data"] },
      generation: 2,
      taskId: `shaping:${SHAPING}`,
    });
  });

  test("a failed project lookup logs ids and the code only", async () => {
    const logger = recordingLogger();
    expect(await sourceFor(detail(), true, logger).read(SHAPING, 1)).toBeUndefined();
    expect(logger.logs).toEqual([
      {
        level: "warn",
        msg: "shaping project not read",
        fields: { shapingId: SHAPING, code: "project-not-found" },
      },
    ]);
  });

  test("shaping without tags", async () => {
    const s = detail({
      sources: [{ kind: "reference", ref: "docs/a.md", version: "v1" }],
    });
    const out = await sourceFor(s).read(SHAPING, 1);
    expect(out?.request.work).toEqual({ kind: "shaping" });
  });

  test("no request for a closed Shaping", async () => {
    const declined = detail({
      state: { stage: "declined", closedAt: new Date(0), reason: "no" },
    });
    expect(await sourceFor(declined).read(SHAPING, 1)).toBeUndefined();
    expect(
      await sourceFor(detail({ state: { stage: "queued" } })).read(SHAPING, 1),
    ).toBeUndefined();
    expect(await sourceFor(detail(), true).read(SHAPING, 1)).toBeUndefined();
    expect(await sourceFor(undefined).read(SHAPING, 1)).toBeUndefined();
  });

  test("launch brief", async () => {
    const out = await sourceFor(detail()).read(SHAPING, 1);
    expect(out?.request.brief).toEqual(
      workBrief({
        kind: "shaping",
        title: "Rate limits",
        sources: [
          { title: "#12 Per-IP cap", body: "Limit requests per IP" },
          { title: "message m-7", body: "" },
        ],
        related: ["#9 Old cap (closed): same endpoint"],
      }),
    );
  });

  test("context text", async () => {
    const s = detail();
    const text = shapingContextText(s);
    expect(text).toContain("# Shaping: Rate limits");
    expect(text).toContain("## Sources");
    expect(text).toContain("#12 Per-IP cap (version v1)");
    expect(text).toContain("Limit requests per IP");
    expect(text).toContain("## Related issues");
    expect(text).toContain("read_forge");
    expect(shapingContextText(s)).toBe(text);
    expect((await sourceFor(s).read(SHAPING, 1))?.context).toBe(text);
  });

  test("long content is cut", () => {
    const content = `${"a".repeat(7_998)}bc${"d".repeat(1_000)}`;
    const text = shapingContextText(
      detail({ sources: [{ kind: "issue", number: 1, version: "v1", title: "T", content }] }),
    );
    expect(text).toContain(`${"a".repeat(7_998)}b…`);
    expect(text).not.toContain("bc");
  });
});
