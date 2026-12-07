import { describe } from "bun:test";
import { connectionRepositoryContract } from "../../test/repository-contract.ts";
import { InMemoryConnectionRepository } from "../testing.ts";

describe("InMemoryConnectionRepository", () => {
  connectionRepositoryContract(async () => ({
    repo: new InMemoryConnectionRepository(),
    [Symbol.asyncDispose]: async () => {},
  }));
});
