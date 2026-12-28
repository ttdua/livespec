import { $ } from "bun";
import * as v from "valibot";
import { briefs } from "./briefs.ts";
import { readJson } from "./schemas.ts";
const state = await readJson("state.json", v.object({ issues: v.record(v.string(), v.number()) }));
const issueNumber = (id: string): number => {
  const number = state.issues[`change:${id}`];
  if (number === undefined) throw new Error(`no issue recorded for change ${id}`);
  return number;
};
for (const [id, b] of Object.entries(briefs)) {
  const title = `${id}: ${b.goal.replace(/\.$/, "")}`;
  await $`gh issue edit ${issueNumber(id)} --repo ttdua/livespec --title ${title}`.quiet();
  process.stdout.write(".");
}
process.stdout.write(" done\n");
