import { ok } from "@livespec/contracts";
import { writtenContentSchemas } from "@livespec/durable-docs/content";
import * as v from "valibot";

import type { MainAgentPorts } from "../change-ports.ts";
import { defineTool, type AnyTool } from "../domain/tool.ts";
import { changeCallerOf, changeStateCheck } from "./change-state.ts";
import { failed } from "./port-errors.ts";
import { line, list, text } from "./schema.ts";

const ROLES = ["main"] as const;

const field = v.exactOptional(text(20_000));
const documentArgs = v.strictObject({
  problem: field,
  scope: field,
  outOfScope: field,
  design: field,
});

function writeDocumentTool({ states, drafts }: MainAgentPorts): AnyTool {
  return defineTool({
    name: "write_change_document",
    description:
      "Write fields of the change document: problem, scope, out of scope and design. " +
      "Only the given fields are written.",
    roles: ROLES,
    args: documentArgs,
    check: changeStateCheck(states, "write_change_document"),
    async run(ctx, args) {
      const written = await drafts.writeDocument(changeCallerOf(ctx), args);
      return written.ok ? ok(written.value) : failed(written.error);
    },
  });
}

const item = line(1, 300);
type DocKind = keyof typeof writtenContentSchemas;

const MAX_CONTENT_CHARS = 50_000;

const contentOf = <K extends DocKind>(kind: K) =>
  v.pipe(
    writtenContentSchemas[kind],
    v.check(
      (content) => JSON.stringify(content).length <= MAX_CONTENT_CHARS,
      `must be at most ${MAX_CONTENT_CHARS} characters as JSON`,
    ),
  );

const added = <K extends DocKind>(kind: K) =>
  v.strictObject({
    op: v.literal("add"),
    kind: v.literal(kind),
    content: contentOf(kind),
  });

const changed = <K extends DocKind>(kind: K) =>
  v.strictObject({
    op: v.literal("change"),
    item,
    kind: v.literal(kind),
    content: contentOf(kind),
  });

const operation = v.variant("op", [
  v.variant("kind", [
    added("capability"),
    added("requirement"),
    added("product"),
    added("constraints"),
    added("glossary-term"),
    added("decision"),
  ]),
  v.variant("kind", [
    changed("capability"),
    changed("requirement"),
    changed("product"),
    changed("constraints"),
    changed("glossary-term"),
    changed("decision"),
  ]),
  v.strictObject({ op: v.literal("remove"), item }),
]);

function editDeltaTool({ states, drafts }: MainAgentPorts): AnyTool {
  return defineTool({
    name: "edit_spec_delta",
    description:
      "Add, change or remove items of the change's spec delta. A change holds the item's full " +
      "new content; a scenario is edited by changing its requirement. " +
      "Each operation is answered on its own.",
    roles: ROLES,
    args: v.strictObject({ operations: list(operation, 1, 50) }),
    check: changeStateCheck(states, "edit_spec_delta"),
    async run(ctx, args) {
      const edited = await drafts.editDelta(changeCallerOf(ctx), args.operations);
      return edited.ok ? ok(edited.value) : failed(edited.error);
    },
  });
}

export function createChangeDraftTools(ports: MainAgentPorts): readonly AnyTool[] {
  return [writeDocumentTool(ports), editDeltaTool(ports)];
}
