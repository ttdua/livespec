import { describe, expect, test } from "bun:test";
import { createUsageReports, sumCosts } from "@livespec/usage";
import { StaticPriceCatalog } from "@livespec/usage/testing";

describe("@livespec/usage entries", () => {
  test("root entry exports createUsageReports", () => {
    expect(typeof createUsageReports).toBe("function");
  });
  test("root entry exports sumCosts", () => {
    expect(sumCosts([])).toEqual({ status: "priced", nanoUsd: 0 });
  });
  test("testing entry exports StaticPriceCatalog", () => {
    expect(new StaticPriceCatalog([]).rates(undefined, "x")).toBeUndefined();
  });
});
