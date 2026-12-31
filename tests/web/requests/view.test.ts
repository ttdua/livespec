import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  discussionView,
  requestDialogView,
} from "../../../apps/web/src/lib/features/requests/domain.ts";
import { at, content, ref, requestView, round } from "./support.ts";

const digest = (s: string) => `d(${s.length})`;
const view = (over: Parameters<typeof requestView>[0] = {}) =>
  requestDialogView(requestView(over), digest);

const recorded = {
  subject: { kind: "change", changeId: idOf("change", "per-ip-cap") },
  origin: {
    phaseId: "build",
    iteration: 2,
    unitId: idOf("unit", "u-77"),
    attempt: 3,
    sessionId: idOf("session", "s-99"),
  },
} as const;

describe("request header", () => {
  test("shows the subject, the phase, when it was asked and whether it blocks", () => {
    expect(view().header).toEqual({
      subject: { reference: ref("change", "per-ip-cap"), label: "change", trackVersion: false },
      phase: "Build",
      openedAt: at.toISOString(),
      blocking: true,
    });
  });

  test("numbers the phase above iteration 1 and adds unit, attempt and session", () => {
    expect(view(recorded).header).toMatchObject({
      phase: "Build (2)",
      unit: { reference: ref("unit", "u-77"), label: "unit", trackVersion: false },
      attempt: 3,
      sessionId: "s-99",
    });
  });

  test("a Shaping is the subject of its review, with no phase", () => {
    const header = view({
      subject: { kind: "shaping", shapingId: idOf("shaping", "sh-1") },
      origin: {},
    }).header;

    expect(header.subject).toEqual({
      reference: ref("shaping", "sh-1"),
      label: "shaping",
      trackVersion: false,
    });
    expect(header).not.toHaveProperty("phase");
  });
});

describe("request content", () => {
  test("Change evidence is not marked, a requirement is, and a session is no chip", () => {
    const evidence = [
      ref("change", "per-ip-cap", 4),
      ref("requirement", "req-limit", 2),
      ref("session", "s-99"),
      ref("pull-request", "7"),
    ];

    expect(view({ content: content({ evidence }) }).evidence).toEqual([
      { reference: ref("change", "per-ip-cap", 4), label: "change", trackVersion: false },
      { reference: ref("requirement", "req-limit", 2), label: "requirement", trackVersion: true },
      { sessionId: "s-99" },
      { reference: ref("pull-request", "7"), label: "pull request", trackVersion: true },
    ]);
  });

  test("claims keep their order and support", () => {
    const claims = [
      {
        text: "The cap is per address",
        evidence: [ref("requirement", "req-limit", 2)],
        support: "supported",
      },
      { text: "X-Forwarded-For can be spoofed", evidence: [], support: "unsupported" },
    ] as const;

    expect(view({ claims }).claims).toEqual([
      {
        text: "The cap is per address",
        supported: true,
        evidence: [
          {
            reference: ref("requirement", "req-limit", 2),
            label: "requirement",
            trackVersion: true,
          },
        ],
      },
      { text: "X-Forwarded-For can be spoofed", supported: false, evidence: [] },
    ]);
  });

  test("carries the request's data, the ask, why now and what waits", () => {
    expect(view()).toMatchObject({
      id: "rq-1",
      projectId: "p-1",
      kind: "question",
      contentVersion: "1|requirement/req-limit@2",
      ask: "Which header is trusted?",
      whyNow: "The rate limit needs the client address",
      onLater: "The change waits",
    });
  });

  test("earlier holds every round below the current one, oldest first", () => {
    const rounds = [
      round(2, { content: content({ ask: "Second ask", evidence: [ref("session", "s-99")] }) }),
      round(3, { outcome: "open" }),
      round(1, { notes: "Split the scenario" }),
    ];

    const earlier = view({ round: 3, rounds }).earlier;

    expect(earlier.map((r) => r.round)).toEqual([1, 2]);
    expect(earlier[0]).toEqual({
      round: 1,
      ask: "Which header is trusted?",
      whyNow: "The rate limit needs the client address",
      evidence: [
        { reference: ref("requirement", "req-limit", 2), label: "requirement", trackVersion: true },
      ],
      options: [
        {
          id: "real-ip",
          label: "X-Real-IP",
          consequence: "Nginx sets it",
          recommended: true,
          requiresNotes: false,
        },
        {
          id: "forwarded",
          label: "X-Forwarded-For",
          consequence: "Proxies append to it",
          recommended: false,
          requiresNotes: false,
        },
      ],
      outcome: { kind: "changes-requested", notes: "Split the scenario", comments: [] },
    });
    expect(earlier[1]).toMatchObject({ ask: "Second ask", evidence: [{ sessionId: "s-99" }] });
  });

  test("no internal id appears in any text field", () => {
    const evidence = [ref("change", "per-ip-cap"), ref("unit", "u-77"), ref("request", "rq-2")];
    const built = view({
      ...recorded,
      content: content({ evidence }),
      round: 2,
      rounds: [round(1)],
    });
    const texts = JSON.stringify(built, (key, value: unknown) =>
      ["id", "projectId", "sessionId", "reference", "version", "contentVersion"].includes(key)
        ? undefined
        : value,
    );

    for (const id of ["per-ip-cap", "u-77", "s-99", "rq-1", "rq-2"]) {
      expect(texts).not.toContain(id);
    }
  });
});

describe("discussion", () => {
  test("lists the messages with their author and counts them as its version", () => {
    const thread = [
      { seq: 1, author: "user", text: "why not the socket address?", at },
      { seq: 2, author: "agent", text: "Nginx hides it", at },
    ] as const;

    expect(discussionView(requestView({ thread }))).toEqual({
      version: "2",
      messages: [
        { seq: 1, author: "you", text: "why not the socket address?", at: at.toISOString() },
        { seq: 2, author: "agent", text: "Nginx hides it", at: at.toISOString() },
      ],
    });
  });
});
