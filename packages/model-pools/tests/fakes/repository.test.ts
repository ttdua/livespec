import { poolsRepositoryContract } from "../testing/repository-contract.ts";
import { InMemoryPoolsRepository } from "./repository.ts";

poolsRepositoryContract(async () => ({
  repo: new InMemoryPoolsRepository(),
  dispose: async () => {},
}));
