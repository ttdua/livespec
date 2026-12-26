import type { ChangeId, ShapingId } from "@livespec/contracts";
import { routingAttempt } from "./attempt.ts";

/** Where the user sends a routed message. A `shape` with a `title` opens a new Shaping. */
export type RedirectTarget =
  | { readonly decision: "reply" }
  | { readonly decision: "attach"; readonly changeId: ChangeId }
  | { readonly decision: "shape"; readonly shapingId: ShapingId }
  | { readonly decision: "shape"; readonly title: string };

/** Who settles a question: the user directly, or the orchestrator from the user's typed answer. */
export type Settler = "user" | "orchestrator";

/**
 * A question about where the message `messageId` goes, asked for its routing attempt `attempt`.
 * `withdrawn` when that message is marked handed back at `attempt`; `settled` once a target is
 * claimed, with `done` once it is carried out.
 */
export type ChatQuestion = Readonly<{
  messageId: string;
  attempt: number;
  choices: readonly RedirectTarget[];
  withdrawn?: true;
  settled?: Readonly<{ target: RedirectTarget; by: Settler; done: boolean }>;
}>;

const destinationOf = (target: RedirectTarget): string => {
  if (target.decision === "reply") return "";
  if (target.decision === "attach") return target.changeId;
  return "shapingId" in target ? `id:${target.shapingId}` : `title:${target.title}`;
};

/** Same decision and same change, Shaping or title; a titled `shape` never equals a targeted one. */
export function sameTarget(a: RedirectTarget, b: RedirectTarget): boolean {
  return a.decision === b.decision && destinationOf(a) === destinationOf(b);
}

type Routed = { redirects: readonly unknown[]; current: { decision: string } };

/** True while `record` is still the `reply` that asking for the routing attempt `attempt` stored. */
export const awaitsAnswer = (attempt: number, record: Routed | undefined): boolean =>
  record?.current.decision === "reply" && routingAttempt(record) === attempt;

/** True while the asked message, routed as `record`, awaits the answer and was not handed back. */
export function isOpen(question: ChatQuestion, record: Routed | undefined): boolean {
  return question.withdrawn !== true && awaitsAnswer(question.attempt, record);
}

/** Index of the choice the question was settled with; undefined when unsettled or not a choice. */
export function chosenIndex(question: ChatQuestion): number | undefined {
  const target = question.settled?.target;
  if (target === undefined) return undefined;
  const index = question.choices.findIndex((choice) => sameTarget(choice, target));
  return index === -1 ? undefined : index;
}
