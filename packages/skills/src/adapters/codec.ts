import type { SkillCodec } from "../domain/values.ts";

export const bunSkillCodec: SkillCodec = {
  sha256(bytes) {
    return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  },
  parseYaml(text) {
    return Bun.YAML.parse(text);
  },
};
