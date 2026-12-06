import { $ } from "bun";
import { briefs } from "./briefs.ts";
const state = await Bun.file("state.json").json();
for (const [id, b] of Object.entries(briefs)) {
  const title = `${id}: ${b.goal.replace(/\.$/, "")}`;
  await $`gh issue edit ${state.issues[`change:${id}`]} --repo ttdua/livespec --title ${title}`.quiet();
  process.stdout.write(".");
}
console.log(" done");
