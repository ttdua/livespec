import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

const LIB = resolve("apps/web/src/lib");
const FROM = /\b(import|export)\s+(type\s+)?([^;'"]*?)\s*from\s*["']([^"']+)["']/gs;
const SIDE_EFFECT = /^\s*import\s*["']([^"']+)["']/gm;
const DYNAMIC = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

/** True when every named specifier is `type X` (or the clause is empty): nothing at runtime. */
function onlyTypes(clause: string): boolean {
  const named = /^\{([^}]*)\}$/.exec(clause.trim());
  if (named === null) return false;
  const items = (named[1] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  return items.every((s) => s.startsWith("type "));
}

/** Source text of a module; for `.svelte` only its `<script>` blocks. */
function sourceOf(file: string): string {
  const text = readFileSync(file, "utf8");
  if (!file.endsWith(".svelte")) return text;
  return [...text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? "").join("\n");
}

/** Specifiers imported at runtime (type-only imports ignored). */
export function runtimeSpecifiers(source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(FROM)) {
    if (m[2] !== undefined || onlyTypes(m[3] ?? "")) continue;
    found.push(m[4] ?? "");
  }
  for (const m of source.matchAll(SIDE_EFFECT)) found.push(m[1] ?? "");
  for (const m of source.matchAll(DYNAMIC)) found.push(m[1] ?? "");
  return found;
}

function resolveLocal(from: string, raw: string): string | null {
  const spec = raw.replace(/\.js$/, ".ts");
  const base = spec.startsWith("#lib/")
    ? resolve(LIB, spec.slice(5))
    : resolve(dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** `@livespec/contracts` is pure (ids, results) and already used by shared client code; so are the root of `@livespec/references` (chips, kinds), not its `/server`, and `@livespec/durable-docs/references` (no runtime import), not the root or `/server` of durable docs; `@livespec/shapings/proposal` and `@livespec/units/edits` reach no storage module. */
const FORBIDDEN =
  /^(bun:|node:|@livespec\/(?!(contracts(\/|$)|references$|durable-docs\/references$|shapings\/proposal$|units\/edits$)))/;

/**
 * Violations reachable from `entries` through relative and `#lib/` runtime imports: forbidden
 * packages and `/server/` modules. `*.remote.ts` files are not followed: kit swaps them for client stubs.
 */
export function clientViolations(entries: readonly string[]): string[] {
  const seen = new Set<string>();
  const violations: string[] = [];
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const spec of runtimeSpecifiers(sourceOf(file))) {
      if (FORBIDDEN.test(spec)) {
        violations.push(`${file} imports ${spec}`);
        continue;
      }
      if (!spec.startsWith(".") && !spec.startsWith("#lib/")) continue;
      const target = resolveLocal(file, spec);
      if (target === null) {
        violations.push(`${file} imports unresolved ${spec}`);
      } else if (target.includes("/server/")) {
        violations.push(`${file} imports server module ${target}`);
      } else if (!target.endsWith(".remote.ts")) {
        visit(target);
      }
    }
  };
  for (const entry of entries) visit(entry);
  return violations;
}
