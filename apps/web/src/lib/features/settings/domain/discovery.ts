import { isRecord } from "@livespec/contracts";
import type { DiscoveredModel } from "@livespec/model-pools";

/** What the discovery of one provider shows. */
export type Discovery = {
  /** Number of the latest call. */
  readonly call: number;
  readonly pending: boolean;
  readonly models: readonly DiscoveredModel[] | null;
  readonly refusal: string | null;
};

export type DiscoveryAnswer =
  { readonly models: readonly DiscoveredModel[] } | { readonly refusal: string };

export const NO_DISCOVERY: Discovery = { call: 0, pending: false, models: null, refusal: null };

const REFUSED = 400;
const FALLBACK = "The provider's models could not be listed.";

/** Begins the next call; the last result stays until its answer. */
export const started = (state: Discovery): Discovery => ({
  ...state,
  call: state.call + 1,
  pending: true,
});

const uniqueById = (models: readonly DiscoveredModel[]): readonly DiscoveredModel[] => [
  ...new Map(models.map((model) => [model.id, model])).values(),
];

/** Takes the answer of `call`, each model id once; the answer of an earlier call changes nothing. */
export function answered(state: Discovery, call: number, answer: DiscoveryAnswer): Discovery {
  if (call !== state.call) return state;
  return "models" in answer
    ? { call, pending: false, models: uniqueById(answer.models), refusal: null }
    : { call, pending: false, models: null, refusal: answer.refusal };
}

/** The message of a refused discovery command, or a fixed one for any other failure. */
export function refusalText(cause: unknown): string {
  if (!isRecord(cause) || cause["status"] !== REFUSED || !isRecord(cause["body"])) return FALLBACK;
  const { message } = cause["body"];
  return typeof message === "string" ? message : FALLBACK;
}
