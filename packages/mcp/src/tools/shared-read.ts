import { domainError, err, ok, SESSION_ROLES } from "@livespec/contracts";
import { parseReference } from "@livespec/references";
import * as v from "valibot";
import { defineTool, type AnyTool } from "../domain/tool.ts";
import type { ProjectForge, ReferenceReader, StatusReader } from "../ports.ts";

export function createSharedReadTools(deps: {
  status: StatusReader;
  references: ReferenceReader;
  projectForge: ProjectForge;
}): readonly AnyTool[] {
  const { status, references, projectForge } = deps;
  return [
    defineTool({
      name: "get_status",
      description: "Read the status of the subject this session is bound to.",
      roles: SESSION_ROLES,
      args: v.strictObject({}),
      run: (ctx) => status.read(ctx.binding),
    }),
    defineTool({
      name: "read_item",
      description:
        "Read a project item by reference text, for example ref:change/<id>@<version>. The status is unavailable when an issue or pull request cannot be read from the forge and has no stored copy.",
      roles: SESSION_ROLES,
      args: v.strictObject({ reference: v.pipe(v.string(), v.maxLength(400)) }),
      async run(ctx, args) {
        const parsed = parseReference(args.reference);
        if (!parsed.ok) return parsed;
        const found = await references.resolve(ctx.binding.projectId, parsed.value);
        const { item, ...rest } = found;
        return ok(
          item === undefined
            ? rest
            : { ...rest, item: { ...item, updatedAt: item.updatedAt.toISOString() } },
        );
      },
    }),
    defineTool({
      name: "search_project",
      description:
        "Search the items of this project by title or reference text. Issues and pull requests need the prefix is: or pr:.",
      roles: SESSION_ROLES,
      args: v.strictObject({
        query: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
        limit: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(50))),
      }),
      async run(ctx, args) {
        const options = args.limit === undefined ? undefined : { limit: args.limit };
        return ok(await references.search(ctx.binding.projectId, args.query, options));
      },
    }),
    defineTool({
      name: "read_forge",
      description:
        "Read an issue, a pull request or the checks of a pull request on the project's forge.",
      roles: SESSION_ROLES,
      args: v.strictObject({
        item: v.picklist(["issue", "pull_request", "checks"]),
        number: v.pipe(v.number(), v.integer(), v.minValue(1)),
      }),
      async run(ctx, args) {
        const target = await projectForge.forProject(ctx.binding.projectId);
        if (!target.ok) return target;
        const { forge, repo } = target.value;
        const read =
          args.item === "issue"
            ? await forge.getIssue(repo, args.number)
            : args.item === "pull_request"
              ? await forge.getPullRequest(repo, args.number)
              : await forge.getChecks(repo, args.number);
        return read.ok ? ok(read.value) : err(domainError(read.error.code, read.error.message));
      },
    }),
  ];
}
