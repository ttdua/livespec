import { describeSecretSourceContract } from "../testing/index.ts";
import { InMemorySecretSource } from "./secret-source.ts";

describeSecretSourceContract("InMemorySecretSource", (v) => new InMemorySecretSource(v));
