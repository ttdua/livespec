import { afterEach, describe, expect, test } from "bun:test";
import { ok } from "@livespec/contracts";
import { createBed, type Bed } from "../testing/index.ts";
import { mainRequest, openOk, scoutRequest, stateOf, tokenOf, until } from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const launched = async (id: Parameters<typeof stateOf>[1]) => {
  await until(async () => ["idle", "failed"].includes((await stateOf(bed, id)) ?? ""));
};

describe("assembly", () => {
  test("Livespec server is added with a token", async () => {
    bed = await createBed({ tier: "deep" });
    const id = await openOk(bed, mainRequest());
    await launched(id);
    const livespec = bed.port.requestOf(id)?.mcpServers.find((s) => s.name === "livespec");
    expect(livespec?.transport).toBe("http");
    if (livespec?.transport !== "http") throw new Error("http server expected");
    expect(livespec.url).toBe("http://127.0.0.1:4321/mcp");
    const bearer = livespec.headers?.["Authorization"]?.replace("Bearer ", "") ?? "";
    expect(bed.tokens.resolve(bearer)?.sessionId).toBe(id);
  });

  test("Skipped server is a warning", async () => {
    bed = await createBed();
    bed.mcp.plan = {
      mcpServers: [],
      tools: [],
      excludeTools: [],
      skipped: [{ name: "sentry", reason: "missing-variable" }],
    };
    const id = await openOk(bed, scoutRequest());
    await launched(id);
    const rows = await bed.pool.activity(id, { after: 0, limit: 10 });
    expect(rows.map((r) => r.text).join("\n")).toContain("sentry");
    expect(rows.map((r) => r.text).join("\n")).toContain("missing-variable");
    expect(rows[0]?.kind).toBe("warning");
  });

  test("Runtime tools are reported before planning", async () => {
    bed = await createBed({ agent: { command: "/bin/pi-acp" } });
    const order: string[] = [];
    const report = { servers: [], tools: ["web_search"] };
    bed.deps.profiles.forAgent = () => ({
      name: "default",
      reportedNames: "any",
      steering: "hold",
      usageSource: "usage",
      skillDelivery: undefined,
      readOnly: "exclude",
      mode: () => undefined,
      env: () => ({}),
      sandboxAccess: () => ({ write: [], writeFiles: [], read: [], keychain: false }),
      sessionMeta: () => undefined,
      runtimeReport: report,
    });
    const reported = bed.mcp.reportRuntimeTools.bind(bed.mcp);
    bed.mcp.reportRuntimeTools = async (a, r) => {
      order.push("report");
      await reported(a, r);
    };
    bed.mcp.planSession = async () => {
      order.push("plan");
      return ok(bed.mcp.plan);
    };
    const id = await openOk(bed, scoutRequest());
    await launched(id);
    expect(order).toEqual(["report", "plan"]);
    expect(bed.mcp.reports[0]?.report).toEqual(report);
  });

  test("The pi profile reports nothing", async () => {
    bed = await createBed({ agent: { command: "/usr/bin/pi-acp" } });
    const id = await openOk(bed, scoutRequest());
    await launched(id);
    expect(bed.mcp.reports).toHaveLength(0);
  });

  test("Flag and inline skills", async () => {
    bed = await createBed({ agent: { skillDelivery: "flag", command: "goose" }, tier: "broad" });
    bed.skills.prepared = { skillPaths: ["/skills/a"], inlineText: '<skill name="a">text</skill>' };
    const flag = await openOk(
      bed,
      scoutRequest({
        role: "implementer",
        work: { kind: "implementer", difficulty: "medium", tags: [], files: [], fixRound: 0 },
      }),
    );
    await launched(flag);
    expect(bed.port.requestOf(flag)?.skillPaths).toEqual(["/skills/a"]);
    expect(bed.port.requestOf(flag)?.preamble).not.toContain(`<skill name=`);
    await bed.pool.dispose();
    await bed.dispose();

    bed = await createBed({ agent: { skillDelivery: "inline", command: "goose" }, tier: "broad" });
    bed.skills.prepared = { skillPaths: [], inlineText: '<skill name="a">text</skill>' };
    const inline = await openOk(
      bed,
      scoutRequest({
        role: "implementer",
        work: { kind: "implementer", difficulty: "medium", tags: [], files: [], fixRound: 0 },
      }),
    );
    await launched(inline);
    const preamble = bed.port.requestOf(inline)?.preamble ?? "";
    expect(preamble).toContain("livespec-implementing");
    expect(preamble.endsWith('<skill name="a">text</skill>')).toBe(true);
  });

  test("Profile delivery wins over the agent row", async () => {
    bed = await createBed({ agent: { skillDelivery: "inline", command: "opencode" } });
    bed.skills.prepared = { skillPaths: [], inlineText: '<skill name="a">text</skill>' };
    const id = await openOk(bed, scoutRequest());
    await launched(id);
    expect((bed.skills.requests[0] as { delivery?: string }).delivery).toBe("project-dir");
    expect(bed.port.requestOf(id)?.preamble).not.toContain("<skill name=");
  });

  test("Reviewer cannot write", async () => {
    bed = await createBed({ models: [{ id: "model-a", tier: "broad" }] });
    bed.mcp.plan = { mcpServers: [], tools: [], excludeTools: ["web_search"], skipped: [] };
    const id = await openOk(
      bed,
      scoutRequest({ role: "reviewer", work: { kind: "reviewer", persona: "security" } }),
    );
    await launched(id);
    expect(bed.port.requestOf(id)?.excludeTools).toEqual(["web_search", "edit", "write"]);
    expect(bed.port.requestOf(id)?.tools).toEqual([]);
  });

  test("a reviewer without a persona gets the whole-change role prompt", async () => {
    bed = await createBed({ tier: "broad" });
    const id = await openOk(bed, scoutRequest({ role: "reviewer", work: { kind: "reviewer" } }));
    await launched(id);
    expect(bed.port.requestOf(id)?.preamble).toContain("## Focus: whole-change");
  });

  test("Reviewer works in its copy", async () => {
    bed = await createBed({ agent: { command: "opencode" }, tier: "broad" });
    const cwd = "/p/acme/app/.worktrees/add-login";
    const id = await openOk(
      bed,
      scoutRequest({ role: "reviewer", cwd, work: { kind: "reviewer", persona: "security" } }),
    );
    await launched(id);
    const copy = `${cwd}/.copy`;
    expect(bed.port.requestOf(id)?.cwd).toBe(copy);
    expect(bed.port.requestOf(id)?.confinement?.lockedPaths).toEqual(["/projects", "/data"]);
    expect(bed.skills.requests).toEqual([
      expect.objectContaining({ delivery: "project-dir", worktreeDir: copy }),
    ]);
    expect((await bed.repo.find(id))?.cwd).toBe(cwd);
  });

  test("Scout reads the real checkout", async () => {
    bed = await createBed();
    const id = await openOk(bed, scoutRequest());
    await launched(id);
    expect(bed.port.requestOf(id)?.cwd).toBe("/work");
    expect(bed.port.requestOf(id)?.confinement).toBeDefined();
  });

  test("A writing role gets no confinement and no scratch folder", async () => {
    bed = await createBed({ tier: "deep" });
    const id = await openOk(bed, mainRequest());
    await launched(id);
    expect(bed.port.requestOf(id)).not.toHaveProperty("confinement");
    expect(bed.scratch.calls).toEqual([]);
  });

  test("Secret variable is not logged", async () => {
    const [variable, header] = ["s3cret-variable", "h3ader-value"];
    bed = await createBed({ tier: "deep" });
    bed.mcp.plan = {
      mcpServers: [
        { transport: "stdio", name: "docs", command: "docs", args: [], env: { TOKEN: variable } },
        {
          transport: "http",
          name: "sentry",
          url: "https://s.example.com",
          headers: { Authorization: header },
        },
      ],
      tools: [],
      excludeTools: [],
      skipped: [],
    };
    const id = await openOk(bed, mainRequest());
    await launched(id);
    const secrets = [variable, header, tokenOf(bed, id)];
    for (const secret of secrets) expect(secret.length).toBeGreaterThanOrEqual(8);
    const text = secrets.join(" ");
    bed.port.emit(id, {
      kind: "tool-call",
      name: `echo ${text}`,
      status: "completed",
      output: text,
      diffs: [{ path: "a.ts", oldText: text, newText: `${text}\n` }],
    });
    await until(async () => (await bed.repo.find(id))?.activityVersion === 1);
    const rows = await bed.pool.activity(id, { after: 0, limit: 100 });
    const hidden = "[redacted] [redacted] [redacted]";
    expect(rows.map((r) => r.text)).toEqual([`echo ${hidden} completed`]);
    const detail = await bed.pool.activityDetail(id, 1);
    expect(detail?.output?.text).toBe(hidden);
    const seen = JSON.stringify([bed.logger.logs, bed.tracer.spans, rows, detail]);
    for (const secret of secrets) expect(seen).not.toContain(secret);
  });
});
