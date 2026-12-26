import {
  idOf,
  type Async,
  type ChangeId,
  type ProjectId,
  type RequestId,
} from "@livespec/contracts";
import type { DurableDocs } from "@livespec/durable-docs";
import type { ForgeItemsService } from "@livespec/forge-items";
import type { RoutingLog } from "@livespec/inputs";
import type { OrchestratorService, RedirectTarget } from "@livespec/orchestrator";
import { formatChip, formatReference, type Reference } from "@livespec/references";
import type { RequestErrorCode } from "@livespec/requests";
import type { InferOutput } from "valibot";
import type { seedChatSchema } from "../schemas/chat-seed.ts";
import {
  abandonChange,
  createChange,
  issueSource,
  mergeChange,
  moveTo,
  openShaping,
  startChange,
  unwrap,
  type StepContext,
  type StepPorts,
} from "./board-seed-steps.ts";

export type ChatSeedInput = DeepReadonly<InferOutput<typeof seedChatSchema>>;

type DeepReadonly<T> = T extends readonly (infer U)[]
  ? readonly DeepReadonly<U>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;
export type SeededChat = { projectId: ProjectId; ids: Record<string, string> };

/** The connection the project keeps when the forge must answer `unavailable`. */
const UNAVAILABLE_CONNECTION = "conn-1";
const DEFAULT_REPO = "chat";
const SCENARIO = "chat";
/** Shaping sources use numbers apart from the seeded forge items. */
const SHAPING_ISSUE_BASE = 900;

type ItemState = "open" | "closed" | "merged";

export type ChatSeedPorts = {
  /** Creates or reuses the project `acme/<repo>` with `connection` as its connection setting. */
  projects: { ensure(repo: string, connection: string): Promise<ProjectId> };
  forge: {
    /** Adds the fixture account (add-only), connects it and creates `acme/<repo>`; returns its ref. */
    connect(repo: string): Promise<string>;
    seedItem(
      ref: string,
      repo: string,
      item: {
        number: number;
        kind: "issue" | "pull-request";
        title: string;
        state: ItemState;
      },
    ): void;
    setItemState(ref: string, repo: string, number: number, state: ItemState): void;
    /** Item listings and searches of the connected forge fail with `unavailable`. */
    failItemReads(ref: string): void;
  };
  items: Pick<ForgeItemsService, "load">;
  steps: StepPorts;
  /** Living spec documents: `{requirement:<name>}` cites one of the project's requirements. */
  docs: Pick<DurableDocs, "living">;
  requests: {
    open(raw: unknown): Async<{ id: RequestId; version: number }, RequestErrorCode>;
  };
  orchestrator: Pick<
    OrchestratorService,
    "postUserMessage" | "postOrchestratorMessage" | "askClarification"
  >;
  routing: Pick<RoutingLog, "record" | "redirect">;
};

type Ids = Record<string, string>;
type Ctx = { ports: ChatSeedPorts; step: StepContext; ids: Ids };

const stepContext = (ports: Pick<ChatSeedPorts, "steps">, projectId: ProjectId): StepContext => ({
  ports: ports.steps,
  projectId,
  scenario: SCENARIO,
});

/**
 * Opens a blocking question about a started change (starting it first) and returns the request
 * with the change's current version, which the chip of a seeded message cites.
 */
export async function openQuestion(
  ports: Pick<ChatSeedPorts, "requests" | "steps">,
  projectId: ProjectId,
  changeId: ChangeId,
  question: { ask: string; whyNow: string; key: string },
): Promise<{ id: RequestId; version: number }> {
  const step = stepContext(ports, projectId);
  await startChange(step, changeId);
  const change = unwrap(await ports.steps.changes.get(changeId));
  if (change.state.stage !== "started") throw new Error(`seed: change ${changeId} is closed`);
  const { phase } = change.state;
  const opened = await ports.requests.open({
    projectId,
    kind: "question",
    subject: { kind: "change", changeId },
    origin: { phaseId: phase.phaseId, phaseKind: phase.kind, iteration: phase.iteration },
    content: {
      ask: question.ask,
      whyNow: question.whyNow,
      evidence: [{ kind: "change", id: changeId, version: change.version }],
      options: [
        { id: "a", label: "Yes", consequence: "The change goes on" },
        { id: "b", label: "No", consequence: "The change stops" },
      ],
      ifNotAnswered: { blocking: true, onLater: "The change waits" },
    },
    key: question.key,
  });
  const request = unwrap(opened);
  return { id: request.id, version: request.version };
}

async function seedChanges(ctx: Ctx, input: ChatSeedInput): Promise<void> {
  for (const spec of input.changes ?? []) {
    const id = await createChange(ctx.step, spec.name);
    ctx.ids[spec.name] = id;
    if (spec.phase !== undefined) await moveTo(ctx.step, id, spec.phase);
    else if (spec.start === true) await startChange(ctx.step, id);
    if (spec.merge === true) await mergeChange(ctx.step, id);
    if (spec.abandon === true) await abandonChange(ctx.step, id);
  }
}

/** Moves the changes with `advanceTo` forward once the messages are posted: widgets then read a newer state. */
async function advanceChanges(ctx: Ctx, input: ChatSeedInput): Promise<void> {
  for (const spec of input.changes ?? []) {
    if (spec.advanceTo !== undefined)
      await moveTo(ctx.step, changeIdOf(ctx, spec.name), spec.advanceTo);
  }
}

function changeIdOf(ctx: Ctx, name: string): ChangeId {
  const id = ctx.ids[name];
  if (id === undefined) throw new Error(`seed: no change named ${name}`);
  return idOf("change", id);
}

/** Merges the changes with `mergeAfter` once the messages are posted: a pick of them is refused. */
async function mergeChangesAfter(ctx: Ctx, input: ChatSeedInput): Promise<void> {
  for (const spec of input.changes ?? []) {
    if (spec.mergeAfter === true) await mergeChange(ctx.step, changeIdOf(ctx, spec.name));
  }
}

async function seedRequests(ctx: Ctx, input: ChatSeedInput): Promise<void> {
  for (const spec of input.requests ?? []) {
    const request = await openQuestion(
      ctx.ports,
      ctx.step.projectId,
      changeIdOf(ctx, spec.change),
      {
        ask: spec.ask,
        whyNow: spec.whyNow,
        key: `chat:request:${spec.ask}`,
      },
    );
    ctx.ids[spec.ask] = request.id;
  }
}

async function seedShapings(ctx: Ctx, input: ChatSeedInput): Promise<void> {
  const specs = input.shapings ?? [];
  for (const [i, spec] of specs.entries()) {
    ctx.ids[spec.title] = await openShaping(ctx.step, spec.title, [
      issueSource(SHAPING_ISSUE_BASE + i),
    ]);
  }
}

async function referenceOf(ctx: Ctx, kind: string, name: string): Promise<Reference> {
  if (kind === "change") {
    const change = unwrap(await ctx.ports.steps.changes.get(changeIdOf(ctx, name)));
    return { kind: "change", id: change.id, version: change.version };
  }
  if (kind === "request") {
    const id = ctx.ids[name];
    if (id === undefined) throw new Error(`seed: no request asking ${name}`);
    return { kind: "request", id, version: 1 };
  }
  if (kind === "requirement") {
    const living = await ctx.ports.docs.living(ctx.step.projectId);
    const found = living.find((i) => i.kind === "requirement" && i.content.name === name);
    if (found === undefined) throw new Error(`seed: no requirement named ${name}`);
    return { kind: "requirement", id: found.id, version: found.version };
  }
  throw new Error(`seed: unknown placeholder kind ${kind}`);
}

const PLACEHOLDER = /\{(change|request|requirement):([^}]+)\}/g;

/** Replaces `{change:<name>}`, `{request:<ask>}` and `{requirement:<name>}` by chips (or by bare references). */
async function expand(ctx: Ctx, text: string, as: "chip" | "reference"): Promise<string> {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(PLACEHOLDER)) {
    const [whole, kind = "", name = ""] = m;
    const ref = await referenceOf(ctx, kind, name);
    out += text.slice(last, m.index);
    out += as === "chip" ? formatChip(name, ref) : formatReference(ref);
    last = m.index + whole.length;
  }
  return out + text.slice(last);
}

type Thread = NonNullable<
  Parameters<ChatSeedPorts["orchestrator"]["postUserMessage"]>[0]["thread"]
>;

function threadOf(ctx: Ctx, spec: string): Thread {
  const [kind, ...rest] = spec.split(":");
  const name = rest.join(":");
  if (kind === "change") return { kind: "change", id: changeIdOf(ctx, name) } as const;
  const id = ctx.ids[name];
  if (kind !== "shaping" || id === undefined) throw new Error(`seed: unknown thread ${spec}`);
  return { kind: "shaping", id: idOf("shaping", id) } as const;
}

type Route = { decision: "reply" | "command" | "attach" | "shape"; change?: string | undefined };

const routingOf = (ctx: Ctx, route: Route) =>
  route.decision === "attach"
    ? { decision: "attach", changeId: changeIdOf(ctx, route.change ?? "") }
    : { decision: route.decision };

type SeededMessage = ChatSeedInput["messages"][number];

type SeededChoice = NonNullable<SeededMessage["question"]>["choices"][number];

function targetOf(ctx: Ctx, choice: SeededChoice): RedirectTarget {
  if (choice.decision === "reply") return { decision: "reply" };
  if (choice.decision === "attach") {
    return { decision: "attach", changeId: changeIdOf(ctx, choice.change ?? "") };
  }
  if (choice.shaping === undefined) return { decision: "shape", title: choice.title ?? "" };
  const id = ctx.ids[choice.shaping];
  if (id === undefined) throw new Error(`seed: no Shaping titled ${choice.shaping}`);
  return { decision: "shape", shapingId: idOf("shaping", id) };
}

async function askQuestion(
  ctx: Ctx,
  projectId: ProjectId,
  text: string,
  { about, choices }: NonNullable<SeededMessage["question"]>,
) {
  const messageId = ctx.ids[`message-${about}`];
  if (messageId === undefined) throw new Error(`seed: no message ${about} to ask about`);
  return unwrap(
    await ctx.ports.orchestrator.askClarification(projectId, {
      messageId,
      question: text,
      choices: choices.map((choice) => targetOf(ctx, choice)),
    }),
  );
}

async function postMessage(ctx: Ctx, projectId: ProjectId, n: number, spec: SeededMessage) {
  const text = await expand(ctx, spec.text, "chip");
  if (spec.question !== undefined) return askQuestion(ctx, projectId, text, spec.question);
  const key = `chat:${projectId}:${n}`;
  const posted =
    spec.author === "user"
      ? await ctx.ports.orchestrator.postUserMessage({
          projectId,
          text,
          key,
          ...(spec.thread === undefined ? {} : { thread: threadOf(ctx, spec.thread) }),
        })
      : await ctx.ports.orchestrator.postOrchestratorMessage({
          projectId,
          text,
          key,
          widgets: await Promise.all((spec.widgets ?? []).map((w) => expand(ctx, w, "reference"))),
          ...(spec.thread === undefined ? {} : { thread: threadOf(ctx, spec.thread) }),
        });
  return unwrap(posted);
}

/** A thread reply the application routed itself answers `already-routed`: that is accepted. */
async function routeMessage(
  ctx: Ctx,
  projectId: ProjectId,
  messageId: string,
  spec: SeededMessage,
) {
  const { routing, redirects } = spec;
  if (routing !== undefined) {
    const recorded = await ctx.ports.routing.record({
      projectId,
      messageId,
      routing: routingOf(ctx, routing),
      reason: "seeded by the fixture",
      evidence: [spec.text.slice(0, 200)],
    });
    if (!recorded.ok && recorded.error.code !== "already-routed") {
      throw new Error(`seed: ${recorded.error.message}`);
    }
  }
  for (const redirect of redirects ?? []) {
    unwrap(await ctx.ports.routing.redirect(projectId, messageId, routingOf(ctx, redirect)));
  }
}

async function seedMessages(ctx: Ctx, input: ChatSeedInput): Promise<void> {
  const { projectId } = ctx.step;
  for (const [i, spec] of input.messages.entries()) {
    const message = await postMessage(ctx, projectId, i + 1, spec);
    ctx.ids[`message-${i + 1}`] = message.id;
    await routeMessage(ctx, projectId, message.id, spec);
  }
}

/** Seeds the items; one with a `copy` is loaded in that state before it gets its forge state. */
async function seedForgeItems(
  ctx: Ctx,
  account: { ref: string; repo: string },
  input: ChatSeedInput,
): Promise<void> {
  const { forge, items } = ctx.ports;
  const { ref, repo } = account;
  const seeded = input.forgeItems ?? [];
  for (const { copy, ...item } of seeded) {
    forge.seedItem(ref, repo, { ...item, state: copy ?? item.state });
  }
  const copied = seeded.filter((item) => item.copy !== undefined);
  if (copied.length === 0) return;
  const loaded = await items.load(ctx.step.projectId, copied, "now");
  const unloaded = copied.find((_item, i) => loaded[i]?.status !== "known");
  if (unloaded !== undefined) throw new Error(`seed: no copy of item ${unloaded.number}`);
  for (const { number, state } of copied) forge.setItemState(ref, repo, number, state);
}

/**
 * Seeds one chat into the project `acme/<repo>` (default `chat`): changes, requests and Shapings
 * through their services, forge items on the fixture account, then the messages with their
 * routing and redirects. Returns the project id and the ids by name (`message-<n>` for messages).
 */
export async function seedChatOn(ports: ChatSeedPorts, input: ChatSeedInput): Promise<SeededChat> {
  const repo = input.repo ?? DEFAULT_REPO;
  const ref = input.forge === "unavailable" ? undefined : await ports.forge.connect(repo);
  const projectId = await ports.projects.ensure(repo, ref ?? UNAVAILABLE_CONNECTION);
  const ctx: Ctx = { ports, step: stepContext(ports, projectId), ids: {} };
  if (ref !== undefined) await seedForgeItems(ctx, { ref, repo }, input);
  if (ref !== undefined && input.forge === "read-fails") ports.forge.failItemReads(ref);
  await seedChanges(ctx, input);
  await seedRequests(ctx, input);
  await seedShapings(ctx, input);
  await seedMessages(ctx, input);
  await advanceChanges(ctx, input);
  await mergeChangesAfter(ctx, input);
  return { projectId, ids: ctx.ids };
}

export type ForgeItemChangePorts = {
  forge: Pick<ChatSeedPorts["forge"], "setItemState">;
  items: ChatSeedPorts["items"];
  /** The account reference and repository name of a seeded project. */
  projects: { find(projectId: ProjectId): Promise<{ connection: string; repo: string }> };
};

/**
 * Changes the state of a seeded item on the fixture forge; with `load`, also reads it so the
 * stored copy changes. A read is by number, so it holds for a pull request too.
 */
export async function changeForgeItemOn(
  ports: ForgeItemChangePorts,
  input: { projectId: ProjectId; number: number; state: ItemState; load: boolean },
): Promise<void> {
  const { projectId, number, state } = input;
  const { connection, repo } = await ports.projects.find(projectId);
  ports.forge.setItemState(connection, repo, number, state);
  if (input.load) await ports.items.load(projectId, [{ kind: "issue", number }], "now");
}
