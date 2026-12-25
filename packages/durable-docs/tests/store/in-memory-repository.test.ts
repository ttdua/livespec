import { describe } from "bun:test";
import { docsRepositoryContract } from "../repository-contract.ts";
import { InMemoryDocsRepository } from "../testing.ts";

describe("InMemoryDocsRepository", () => {
  docsRepositoryContract(async () => {
    const repo = new InMemoryDocsRepository();
    return {
      repo,
      failVersionInsertFor: async (id) => repo.failVersionInsertFor(id),
      recorded: () => repo.recorded,
      [Symbol.asyncDispose]: async () => {},
    };
  });
});
