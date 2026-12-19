import type { DomainEvent } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "@livespec/references/server";
import type { Kysely } from "kysely";
import type { Survey } from "../domain/survey.ts";
import { sqliteSurveyRepository } from "../store/survey-repository.ts";
import type { ScoutsTables } from "../store/schema.ts";

const firstLine = (s: string): string => s.split("\n", 1)[0] ?? "";

const findingText = (f: Survey["findings"][number]): string =>
  [f.text, ...f.files.map((x) => (x.line === undefined ? x.path : `${x.path}:${x.line}`))].join(
    "\n",
  );

function textOf(s: Survey): string {
  const parts = s.findings.map(findingText);
  if (s.state.kind === "submitted") {
    parts.push(s.state.result.summary, ...s.state.result.openPoints);
  }
  return parts.join("\n");
}

const upsert = (s: Survey, at: Date): IndexOp => ({
  op: "upsert",
  item: {
    kind: "session",
    id: s.id,
    version: s.version,
    title: firstLine(s.task),
    path: "",
    text: textOf(s),
    state: s.state.kind,
    open: s.state.kind === "open",
    updatedAt: at,
  },
});

async function read(db: Kysely<ScoutsTables>, event: DomainEvent): Promise<readonly IndexOp[]> {
  if (event.type !== "scouts.changed") return [];
  const survey = await sqliteSurveyRepository(db).byId(event.payload.surveyId);
  return survey === undefined ? [] : [upsert(survey, event.occurredAt)];
}

/** Makes surveys referenceable: kind `session`, text = findings and result. */
export const scoutSurveyItemSource: ItemSource<ScoutsTables> = {
  name: "scouts",
  eventTypes: ["scouts.changed"],
  read,
};
