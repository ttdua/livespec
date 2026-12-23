// Fake ACP agent for probe tests. Run as `bun fake-acp-agent.ts <scenario.json>`.
import { appendFileSync, readFileSync } from "node:fs";
import {
  agent,
  ndJsonStream,
  RequestError,
  type SessionConfigOption,
} from "@agentclientprotocol/sdk";
import * as v from "valibot";

const scenarioSchema = v.object({
  mode: v.optional(
    v.picklist([
      "normal",
      "hang-initialize",
      "hang-set-config",
      "no-model-option",
      "garbage-stdout",
      "exit-after-initialize",
      "close-and-exit",
      "partial-garbage",
      "noisy-exit",
      "spawn-grandchild",
    ]),
  ),
  models: v.array(v.object({ id: v.string(), levels: v.array(v.string()) })),
  close: v.optional(v.boolean()),
  record: v.string(),
});
type Scenario = v.InferOutput<typeof scenarioSchema>;

const scenarioPath = process.argv[2];
if (scenarioPath === undefined) throw new Error("scenario path required");
const scenario: Scenario = v.parse(
  v.pipe(v.string(), v.parseJson(), scenarioSchema),
  readFileSync(scenarioPath, "utf8"),
);
const mode = scenario.mode ?? "normal";

const record = (entry: unknown) => appendFileSync(scenario.record, `${JSON.stringify(entry)}\n`);
record({ pid: process.pid });

const never = () => new Promise<never>(() => {});
let current = 0;

function configOptions() {
  const model = scenario.models[current];
  const options: SessionConfigOption[] = [];
  if (mode !== "no-model-option") {
    options.push({
      id: "model",
      name: "Model",
      type: "select",
      category: "model",
      currentValue: model?.id ?? "",
      options: scenario.models.map((m) => ({ value: m.id, name: m.id })),
    });
  }
  const levels = model?.levels ?? [];
  if (levels.length > 0) {
    options.push({
      id: "thinkingLevel",
      name: "Thinking level",
      type: "select",
      category: "thought_level",
      currentValue: levels[0] ?? "",
      options: levels.map((l) => ({ value: l, name: l })),
    });
  }
  return options;
}

const app = agent()
  .onRequest("initialize", async ({ params }) => {
    record({ method: "initialize", params });
    if (mode === "hang-initialize") return never();
    return {
      protocolVersion: 1,
      agentCapabilities: { sessionCapabilities: scenario.close === true ? { close: {} } : {} },
    };
  })
  .onRequest("session/new", async ({ params }) => {
    record({ method: "session/new", params });
    if (mode === "exit-after-initialize") process.exit(3);
    return { sessionId: "probe-session", configOptions: configOptions() };
  })
  .onRequest("session/set_config_option", async ({ params }) => {
    record({ method: "session/set_config_option", params });
    if (mode === "hang-set-config") return never();
    if (params.configId === "model") {
      const index = scenario.models.findIndex((m) => m.id === params.value);
      if (index < 0) throw RequestError.invalidParams(params, "unknown model");
      current = index;
    }
    return { configOptions: configOptions() };
  })
  .onRequest("session/close", async ({ params }) => {
    record({ method: "session/close", params });
    if (mode === "close-and-exit") setImmediate(() => process.exit(0));
    return {};
  });

if (mode === "spawn-grandchild") {
  const child = Bun.spawn(["sleep", "300"], { stdio: ["ignore", "ignore", "ignore"] });
  record({ grandchildPid: child.pid });
  setInterval(() => {}, 1000);
} else if (mode === "partial-garbage") {
  process.stdout.write("not json at all");
  process.exit(0);
} else if (mode === "noisy-exit") {
  process.stderr.write(`\u0007\u001b[31m${"x".repeat(3000)}\u001b[0m`);
  process.exit(2);
} else if (mode === "garbage-stdout") {
  process.stdout.write("this is not json\n");
  setInterval(() => {}, 1000);
} else {
  const output = new WritableStream<Uint8Array>({
    write(chunk) {
      process.stdout.write(chunk);
    },
  });
  app.connect(ndJsonStream(output, Bun.stdin.stream()));
}
