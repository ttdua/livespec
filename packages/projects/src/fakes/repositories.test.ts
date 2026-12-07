import { describeRepositoryContract } from "../testing/repository-contract.ts";
import { InMemoryRepositories } from "./repositories.ts";

describeRepositoryContract("in-memory", async () => ({
  repos: new InMemoryRepositories().for(),
  dispose: async () => {},
}));
