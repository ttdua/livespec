import { describeSessionRepositoryContract } from "../testing/index.ts";
import { inMemorySessionRepository } from "./session-repository.ts";

describeSessionRepositoryContract("in-memory", async () => ({
  repo: inMemorySessionRepository(),
  dispose: async () => undefined,
}));
