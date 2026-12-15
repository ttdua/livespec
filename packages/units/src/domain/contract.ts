import type { DocId } from "@livespec/contracts";
import type { ContractIssue, UnitContract } from "./unit.ts";

export const MAX_NAME_LENGTH = 41;
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

type NamedContract = { readonly name: string; readonly contract: UnitContract };
type Known = ReadonlyMap<DocId, readonly string[]>;

const issue = (path: string, message: string): ContractIssue => ({ path, message });

function nameIssues(units: readonly NamedContract[]): ContractIssue[] {
  const seen = new Set<string>();
  return units.flatMap(({ name }, i) => {
    const out: ContractIssue[] = [];
    if (!NAME.test(name) || name.length > MAX_NAME_LENGTH) {
      out.push(
        issue(
          `${i}.name`,
          `name must match ${NAME.source} and be at most ${MAX_NAME_LENGTH} characters`,
        ),
      );
    }
    if (seen.has(name)) out.push(issue(`${i}.name`, `duplicate unit name "${name}"`));
    seen.add(name);
    return out;
  });
}

function coverIssues(c: UnitContract, i: number, known: Known): ContractIssue[] {
  const out: ContractIssue[] = [];
  if (c.covers.length === 0) out.push(issue(`${i}.covers`, "covers must not be empty"));
  c.covers.forEach((id, j) => {
    if (!known.has(id)) out.push(issue(`${i}.covers.${j}`, `unknown requirement "${id}"`));
  });
  c.scenarios.forEach((s, j) => {
    const names = known.get(s.requirementId);
    if (!c.covers.includes(s.requirementId)) {
      out.push(issue(`${i}.scenarios.${j}`, `requirement "${s.requirementId}" is not covered`));
    } else if (names && !names.includes(s.name)) {
      out.push(issue(`${i}.scenarios.${j}`, `unknown scenario "${s.name}"`));
    }
  });
  return out;
}

const badFile = (file: string) =>
  file.trim() === "" || file.startsWith("/") || file.split("/").includes("..");

function fileIssues(c: UnitContract, i: number): ContractIssue[] {
  const out: ContractIssue[] = [];
  if (c.files.length === 0) out.push(issue(`${i}.files`, "files must not be empty"));
  c.files.forEach((f, j) => {
    if (badFile(f)) out.push(issue(`${i}.files.${j}`, "file must be a relative path without .."));
  });
  return out;
}

function verifyIssues(c: UnitContract, i: number): ContractIssue[] {
  return c.verify.trim() === "" || /[\r\n]/.test(c.verify.trim())
    ? [issue(`${i}.verify`, "verify must be one non-empty line")]
    : [];
}

function dependIssues(units: readonly NamedContract[]): ContractIssue[] {
  const names = new Set(units.map((u) => u.name));
  return units.flatMap(({ contract }, i) =>
    contract.depends.flatMap((dep, j) =>
      names.has(dep) ? [] : [issue(`${i}.depends.${j}`, `unknown dependency "${dep}"`)],
    ),
  );
}

/**
 * Three-colour DFS, O(V+E). One issue per back edge, reported at the unit the
 * cycle re-enters (the first unit of it reached in plan order).
 */
function cycleIssues(units: readonly NamedContract[]): ContractIssue[] {
  const edges = new Map(units.map((u) => [u.name, u.contract.depends]));
  const index = new Map(units.map((u, i) => [u.name, i]));
  const grey: string[] = [];
  const black = new Set<string>();
  const out: ContractIssue[] = [];
  const visit = (name: string): void => {
    grey.push(name);
    for (const next of edges.get(name) ?? []) {
      const at = grey.indexOf(next);
      if (at >= 0) {
        const ring = [...grey.slice(at), next].join(" → ");
        out.push(issue(`${index.get(next)}.depends`, `dependency cycle ${ring}`));
      } else if (edges.has(next) && !black.has(next)) {
        visit(next);
      }
    }
    grey.pop();
    black.add(name);
  };
  for (const { name } of units) {
    if (!black.has(name)) visit(name);
  }
  return out;
}

/** Every invalid field of the plan's units. Pure: names are matched by the caller. */
export function checkContracts(
  units: readonly NamedContract[],
  ctx: { readonly known: Known },
): readonly ContractIssue[] {
  const perUnit = units.flatMap(({ contract }, i) => [
    ...coverIssues(contract, i, ctx.known),
    ...fileIssues(contract, i),
    ...verifyIssues(contract, i),
  ]);
  return [...nameIssues(units), ...perUnit, ...dependIssues(units), ...cycleIssues(units)];
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => [k, sortKeys(v)]),
  );
}

/** Deterministic JSON of the contract: object keys sorted, array order kept. */
export function canonicalContract(c: UnitContract): string {
  return JSON.stringify(
    sortKeys({
      covers: c.covers,
      scenarios: c.scenarios,
      files: c.files,
      depends: c.depends,
      verify: c.verify,
    }),
  );
}
