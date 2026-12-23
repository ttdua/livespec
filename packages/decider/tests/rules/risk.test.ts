import { describe, expect, test } from "bun:test";
import { inferUnitTags } from "../../src/rules/profile.ts";
import { RISK_SIGNAL_MEANINGS, knownSignals, riskSignalsOf } from "../../src/rules/risk.ts";

const INFERENCE_FILES = [
  "web/Button.tsx",
  "styles/app.scss",
  "schema.sql",
  "db/migrations/002_add.ts",
  "Dockerfile",
  ".github/workflows/ci.yml",
  "scripts/release.sh",
  "src/domain/order.ts",
];

describe("riskSignalsOf", () => {
  test("a migration path yields the migration signal", () => {
    expect(riskSignalsOf(["src/app.ts", "db/migrations/002_add.ts"])).toEqual(["migration"]);
  });

  test("a .sql file yields the migration signal", () => {
    expect(riskSignalsOf(["schema.sql"])).toEqual(["migration"]);
  });

  test("the signal is reported once for several data files", () => {
    expect(riskSignalsOf(["a.sql", "db/migrations/001.ts"])).toEqual(["migration"]);
  });

  test("ordinary files yield no signal", () => {
    expect(
      riskSignalsOf(["src/auth/login.ts", ".github/workflows/release.yml", "web/Button.svelte"]),
    ).toEqual([]);
  });

  test.each(INFERENCE_FILES)("%s has the signal exactly when it has the data tag", (file) => {
    expect(riskSignalsOf([file]).length > 0).toBe(inferUnitTags([file]).includes("data"));
  });
});

describe("RISK_SIGNAL_MEANINGS", () => {
  test("the migration meaning states that reverting the code does not undo it", () => {
    expect(RISK_SIGNAL_MEANINGS.migration).toContain("reverting the code does not undo");
  });
});

describe("knownSignals", () => {
  test("drops unknown names and keeps known ones once", () => {
    expect(knownSignals(["touches-auth", "migration", "migration"])).toEqual(["migration"]);
  });
});
