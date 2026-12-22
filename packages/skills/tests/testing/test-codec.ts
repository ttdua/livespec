import type { SkillCodec } from "../../src/domain/values.ts";

export const testCodec: SkillCodec = {
  sha256(bytes) {
    return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  },
  parseYaml(text) {
    return Bun.YAML.parse(text);
  },
};
