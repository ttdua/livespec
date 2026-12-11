import { describeHolderSourceContract } from "../testing/holder-source-contract.ts";
import { InMemoryHolderSource } from "./holder-source.ts";

describeHolderSourceContract("InMemoryHolderSource", () => {
  const source = new InMemoryHolderSource();
  return { source, hold: (p, h) => source.add(p, h) };
});
