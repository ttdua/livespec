import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { inMemoryReviewRepositories } from "../fakes/repository.ts";
import { findingOf, roundOf } from "../testing/builders.ts";
import { describeReviewRepositoryContract } from "../testing/repository-contract.ts";
import {
  reviewsMigrations,
  sqliteReviewRepositories,
  type ReviewsTables,
} from "../../src/store/index.ts";

type Db = OutboxTables & ReviewsTables;

describeReviewRepositoryContract("sqlite", async () => {
  const store = await createTestStore<Db>({ modules: [reviewsMigrations] });
  return { repo: sqliteReviewRepositories(store.db), dispose: () => store.dispose() };
});

describeReviewRepositoryContract("in-memory", async () => ({
  repo: inMemoryReviewRepositories()(),
  dispose: async () => {},
}));

describe("sqlite specifics", () => {
  test("a corrupt finding makes the read throw naming the finding", async () => {
    const store = await createTestStore<Db>({ modules: [reviewsMigrations] });
    try {
      const repo = sqliteReviewRepositories(store.db);
      const round = roundOf("r1");
      await repo.insertRound(round);
      await repo.insertFindings([findingOf("f1", round)]);
      await store.db.updateTable("review_finding").set({ route: "{" }).execute();
      await expect(repo.getFinding(idOf("finding", "f1"))).rejects.toThrow(
        "corrupt review finding f1",
      );
    } finally {
      await store.dispose();
    }
  });

  test.each([
    ["finding", "severity", "invalid severity"],
    ["finding", "category", "invalid category"],
    ["round", "iteration", "invalid iteration"],
    ["round", "number", "invalid number"],
  ] as const)("a corrupt %s %s names the row", async (kind, column, message) => {
    const store = await createTestStore<Db>({ modules: [reviewsMigrations] });
    try {
      const repo = sqliteReviewRepositories(store.db);
      const round = roundOf("r1");
      await repo.insertRound(round);
      await repo.insertFindings([findingOf("f1", round)]);
      if (kind === "finding") {
        await store.db
          .updateTable("review_finding")
          .set({ [column]: "bogus" })
          .execute();
        await expect(repo.getFinding(idOf("finding", "f1"))).rejects.toThrow(
          `corrupt review finding f1: ${message}`,
        );
      } else {
        await store.db
          .updateTable("review_round")
          .set({ [column]: 1.5 })
          .execute();
        await expect(repo.getRound(round.id)).rejects.toThrow(
          `corrupt review round r1: ${message}`,
        );
      }
    } finally {
      await store.dispose();
    }
  });

  test("inserting a finding of an unknown round throws", async () => {
    const store = await createTestStore<Db>({ modules: [reviewsMigrations] });
    try {
      const repo = sqliteReviewRepositories(store.db);
      await expect(repo.insertFindings([findingOf("f1", roundOf("ghost"))])).rejects.toThrow(
        "is not stored",
      );
    } finally {
      await store.dispose();
    }
  });
});
