import { deciderStoreContract } from "../testing/store-contract.ts";
import { memoryDeciderStore } from "./memory-store.ts";

deciderStoreContract(async () => ({ store: memoryDeciderStore(), dispose: async () => {} }));
