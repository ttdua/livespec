import type { Change, ChangeErrorCode, ClosedChange } from "@livespec/changes";
import {
  domainError,
  err,
  idOf,
  ok,
  type ChangeId,
  type ModelRef,
  type Priority,
  type ProjectId,
  type RepoRef,
  type SessionId,
  type ShapingId,
} from "@livespec/contracts";
import type { RoutingLog } from "@livespec/inputs";
import type { Shaping, ShapingErrorCode, ShapingSource } from "@livespec/shapings";
import type { ChatMessage } from "../../src/domain/message.ts";
import type { NoticeFacts } from "../../src/domain/texts.ts";
import type { ChatStore } from "../../src/ports.ts";
import type {
  ChangesPort,
  ConversationPort,
  OpenUnit,
  ProjectsPort,
  RelaySubmission,
  RequestsPort,
  ShapingsPort,
  WaitingRequest,
} from "../../src/server/ports.ts";

type ChangeStage = "not-started" | "started" | "closed";

/** As the port's row, with `openedAt` filled in when left out. */
type Seed<T extends { openedAt: Date }> = Omit<T, "openedAt"> & { openedAt?: Date };

const withOpenedAt = <T extends { openedAt: Date }>(rows: readonly Seed<T>[]) =>
  rows.map((row) => ({ ...row, openedAt: row.openedAt ?? AT }));

export type FakeChanges = ChangesPort & {
  add(input: {
    id: string;
    projectId: ProjectId;
    stage: ChangeStage;
    mainSession?: string;
  }): ChangeId;
  notesOf(id: ChangeId): readonly string[];
  /** Makes the next `ensureMainSession` calls fail with `code`. */
  refuseEnsure(code: ChangeErrorCode | undefined): void;
  readonly commands: readonly string[];
  setOpen(projectId: ProjectId, units: readonly Seed<OpenUnit>[]): void;
  setClosed(projectId: ProjectId, changes: readonly ClosedChange[]): void;
};

const PIN = { packId: "pack", versionId: "v1", number: 1 } as const;
const AT = new Date("2026-12-08T00:00:00Z");

function changeOf(
  id: ChangeId,
  projectId: ProjectId,
  stage: ChangeStage,
  notes: readonly string[],
  mainSession: SessionId | undefined,
): Change {
  const state: Change["state"] =
    stage === "not-started"
      ? { stage }
      : stage === "closed"
        ? { stage, outcome: { kind: "abandoned" }, closedAt: AT }
        : {
            stage,
            pin: PIN,
            phase: { phaseId: "build", kind: "build", iteration: 1 },
            paused: false,
            mainSessionOpened: mainSession !== undefined,
            startedAt: AT,
            changeIterations: 0,
            leftPlan: false,
            phaseIterations: {},
          };
  return {
    id,
    projectId,
    name: `name-${id}`,
    createdAt: AT,
    priority: "normal",
    dependsOn: [],
    context: { summary: "", references: [], notes },
    state,
    version: 1,
  };
}

/** In-memory `ChangesPort`; a refused routing leaves no note, as the real single transaction does. */
export function fakeChanges(routing: RoutingLog): FakeChanges {
  const rows = new Map<
    ChangeId,
    { projectId: ProjectId; stage: ChangeStage; notes: string[]; session?: SessionId }
  >();
  const commands: string[] = [];
  const open = new Map<ProjectId, readonly OpenUnit[]>();
  const closed = new Map<ProjectId, readonly ClosedChange[]>();
  let refuse: ChangeErrorCode | undefined;
  const view = (id: ChangeId): Change | undefined => {
    const row = rows.get(id);
    return row === undefined
      ? undefined
      : changeOf(id, row.projectId, row.stage, row.notes, row.session);
  };
  const missing = (id: ChangeId) => err(domainError("change-not-found", `change ${id} not found`));
  return {
    add: ({ id, projectId, stage, mainSession }) => {
      const changeId = idOf("change", id);
      rows.set(changeId, {
        projectId,
        stage,
        notes: [],
        ...(mainSession === undefined ? {} : { session: idOf("session", mainSession) }),
      });
      return changeId;
    },
    notesOf: (id) => rows.get(id)?.notes ?? [],
    refuseEnsure: (code) => {
      refuse = code;
    },
    commands,
    setOpen: (projectId, units) => {
      open.set(projectId, withOpenedAt<OpenUnit>(units));
    },
    setClosed: (projectId, changes) => {
      closed.set(projectId, changes);
    },
    get: async (id) => view(id),
    mainSession: async (id) => rows.get(id)?.session,
    ensureMainSession: async (id) => {
      const row = rows.get(id);
      const change = view(id);
      if (row === undefined || change === undefined) return missing(id);
      if (refuse !== undefined) return err(domainError(refuse, "scripted refusal"));
      if (row.session === undefined) {
        row.session = idOf("session", `main-${id}`);
        return ok(view(id) ?? change);
      }
      return ok(change);
    },
    appendContextAndRoute: async ({ projectId, changeId, note, routing: step }) => {
      const row = rows.get(changeId);
      if (row === undefined || row.projectId !== projectId) return missing(changeId);
      if (row.stage === "closed") {
        return err(domainError("change-closed", `change ${changeId} is closed`));
      }
      row.notes.push(note);
      const stored =
        step.kind === "record"
          ? await routing.record(step.raw)
          : await routing.redirect(projectId, step.messageId, step.raw, {
              keepLinks: step.keepLinks ?? false,
            });
      if (!stored.ok) row.notes.pop();
      return stored;
    },
    command: async (id, action) => {
      commands.push(`${action}:${id}`);
      const change = view(id);
      return change === undefined ? missing(id) : ok(change);
    },
    setPriority: async (id, priority: Priority) => {
      commands.push(`set-priority:${id}:${priority}`);
      const change = view(id);
      return change === undefined ? missing(id) : ok(change);
    },
    listOpen: async (projectId) => open.get(projectId) ?? [],
    listClosedSince: async (projectId, since) =>
      (closed.get(projectId) ?? []).filter((c) => c.closedAt >= since),
  };
}

export type FakeShapings = ShapingsPort & {
  sourcesOf(id: ShapingId): readonly ShapingSource[];
  close(id: ShapingId): void;
  readonly all: () => readonly Shaping[];
  setOpen(projectId: ProjectId, units: readonly Seed<OpenUnit>[]): void;
};

const identityOf = (s: ShapingSource): string =>
  s.kind === "issue"
    ? `issue/${s.number}`
    : s.kind === "message"
      ? `message/${s.messageId}`
      : `reference/${s.ref}`;

const holds = (sources: readonly ShapingSource[], messageId: string) =>
  sources.some((s) => s.kind === "message" && s.messageId === messageId);

export function fakeShapings(): FakeShapings {
  const rows = new Map<ShapingId, { shaping: Shaping; sources: ShapingSource[]; key: string }>();
  const open = new Map<ProjectId, readonly OpenUnit[]>();
  const missing = (id: ShapingId) =>
    err(domainError<ShapingErrorCode>("shaping-not-found", `shaping ${id} not found`));
  return {
    sourcesOf: (id) => rows.get(id)?.sources ?? [],
    close: (id) => {
      const row = rows.get(id);
      if (row !== undefined) {
        row.shaping = {
          ...row.shaping,
          state: {
            stage: "declined",
            closedAt: AT,
            reason: "closed",
          },
        };
      }
    },
    all: () => [...rows.values()].map((r) => r.shaping),
    setOpen: (projectId, units) => {
      open.set(projectId, withOpenedAt<OpenUnit>(units));
    },
    open: async ({ projectId, title, sources, key }) => {
      for (const row of rows.values()) {
        if (row.key === key && row.shaping.projectId === projectId) return ok(row.shaping);
      }
      const id = idOf("shaping", `sh-${rows.size + 1}`);
      const shaping: Shaping = {
        id,
        projectId,
        title,
        openedAt: AT,
        updatedAt: AT,
        pin: PIN,
        round: 1,
        state: { stage: "active", activatedAt: AT },
        version: 1,
      };
      rows.set(id, { shaping, sources: [...sources], key });
      return ok(shaping);
    },
    addSources: async (id, sources) => {
      const row = rows.get(id);
      if (row === undefined) return missing(id);
      if (row.shaping.state.stage === "approved" || row.shaping.state.stage === "declined") {
        return err(domainError<ShapingErrorCode>("shaping-closed", `shaping ${id} is closed`));
      }
      for (const source of sources) {
        const latest = row.sources.findLast((s) => identityOf(s) === identityOf(source));
        if (latest?.version !== source.version) row.sources.push(source);
      }
      return ok(row.shaping);
    },
    get: async (id) => rows.get(id)?.shaping,
    holdsMessage: async (projectId, id, messageId) => {
      const row = rows.get(id);
      return row?.shaping.projectId === projectId && holds(row.sources, messageId);
    },
    listOpen: async (projectId) => open.get(projectId) ?? [],
  };
}

export type FakeRequests = RequestsPort & {
  readonly opened: readonly unknown[];
  setWaiting(projectId: ProjectId, waiting: readonly Seed<WaitingRequest>[]): void;
};

export function fakeRequests(): FakeRequests {
  const opened: unknown[] = [];
  const waiting = new Map<ProjectId, readonly WaitingRequest[]>();
  return {
    opened,
    setWaiting: (projectId, list) => {
      waiting.set(projectId, withOpenedAt<WaitingRequest>(list));
    },
    open: async (raw) => {
      opened.push(raw);
      return ok({ id: `request-${opened.length}` });
    },
    listWaiting: async (projectId) => waiting.get(projectId) ?? [],
  };
}

export type FakeProjects = ProjectsPort & {
  /** Adds the project, or replaces it (a model change). */
  add(projectId: ProjectId, repo?: RepoRef, model?: ModelRef): void;
  remove(projectId: ProjectId): void;
};

export function fakeProjects(): FakeProjects {
  const rows = new Map<ProjectId, { id: ProjectId; repo: RepoRef; orchestratorModel: ModelRef }>();
  return {
    add: (projectId, repo = { host: "github.com", owner: "acme", name: "shop" }, model) => {
      rows.set(projectId, {
        id: projectId,
        repo,
        orchestratorModel: model ?? { agentId: idOf("agent", "pi-ai"), modelId: "acme/router-1" },
      });
    },
    remove: (projectId) => {
      rows.delete(projectId);
    },
    get: async (projectId) => rows.get(projectId),
  };
}

export type Submission = Readonly<{
  projectId: ProjectId;
  messageId: string;
  attempt: number;
  note?: string;
}>;

export type RecordingConversation = ConversationPort & {
  readonly submissions: Submission[];
  readonly relays: { projectId: ProjectId; relay: RelaySubmission }[];
  readonly notices: { projectId: ProjectId; notice: NoticeFacts }[];
};

/** With `chat`, a submission is marked in the store as the runtime does once it accepts a message. */
export function recordingConversation(chat?: ChatStore): RecordingConversation {
  const submissions: Submission[] = [];
  const relays: RecordingConversation["relays"] = [];
  const notices: RecordingConversation["notices"] = [];
  return {
    submissions,
    relays,
    notices,
    submitMessage: async (projectId, message: ChatMessage, attempt, note) => {
      await chat?.markSubmitted(projectId, message.id, attempt);
      submissions.push({
        projectId,
        messageId: message.id,
        attempt,
        ...(note === undefined ? {} : { note }),
      });
    },
    relay: async (projectId, relay) => {
      relays.push({ projectId, relay });
    },
    notice: async (projectId, notice) => {
      notices.push({ projectId, notice });
    },
  };
}
