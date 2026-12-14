import type { DomainError, Result, Tracer } from "@livespec/contracts";
import type { SkillLibrary } from "./skill-library.ts";

const hasCode = (v: unknown): v is Result<unknown, DomainError<string>> =>
  typeof v === "object" && v !== null && "ok" in v;

/** Runs `fn` in a span `skills.<command>`; a refused result sets `error.code` on the span. */
function inSpan<T>(tracer: Tracer, command: string, fn: () => Promise<T>): Promise<T> {
  return tracer.span(`skills.${command}`, async (span) => {
    const result = await fn();
    if (hasCode(result) && !result.ok) span.setAttribute("error.code", result.error.code);
    return result;
  });
}

/** Wraps every library command in its span. */
export function traced(tracer: Tracer, inner: SkillLibrary): SkillLibrary {
  return {
    importSource: (spec) => inSpan(tracer, "importSource", () => inner.importSource(spec)),
    updateSource: (id) => inSpan(tracer, "updateSource", () => inner.updateSource(id)),
    listSources: () => inSpan(tracer, "listSources", () => inner.listSources()),
    listSkills: () => inSpan(tracer, "listSkills", () => inner.listSkills()),
    listVersions: (name) => inSpan(tracer, "listVersions", () => inner.listVersions(name)),
    listAllVersions: () => inSpan(tracer, "listAllVersions", () => inner.listAllVersions()),
    projectSkills: (projectId) =>
      inSpan(tracer, "projectSkills", () => inner.projectSkills(projectId)),
    setProjectSkill: (projectId, name, input) =>
      inSpan(tracer, "setProjectSkill", () => inner.setProjectSkill(projectId, name, input)),
    prepareSession: (req) => inSpan(tracer, "prepareSession", () => inner.prepareSession(req)),
    deliveryFor: (sessionId) => inSpan(tracer, "deliveryFor", () => inner.deliveryFor(sessionId)),
  };
}
