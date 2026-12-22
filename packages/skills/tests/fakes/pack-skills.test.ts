import { describePackSkillsContract } from "../testing/pack-skills-contract.ts";
import { emptyPackSkills, InMemoryPackSkills } from "./pack-skills.ts";

const file = (path: string) => ({ path, bytes: new Uint8Array([1]) });

describePackSkillsContract("InMemoryPackSkills", () => ({
  pack: new InMemoryPackSkills({
    v1: {
      define: {
        main: [
          { name: "spec-driven-development", description: "d", files: [file("SKILL.md")] },
          { name: "tdd", description: "d", files: [file("SKILL.md")] },
        ],
      },
    },
  }),
  known: {
    versionId: "v1",
    phaseId: "define",
    role: "main",
    names: ["spec-driven-development", "tdd"],
  },
}));

describePackSkillsContract("emptyPackSkills", () => ({ pack: emptyPackSkills, known: null }));
