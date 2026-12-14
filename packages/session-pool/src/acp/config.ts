import type { Effort } from "@livespec/contracts";
import type { ConfigOption, SessionModes } from "./protocol.ts";

/** One `session/set_config_option` call, or a reason the value stays as it is. */
export type OptionStep =
  | { readonly kind: "set"; readonly configId: string; readonly value: string }
  | { readonly kind: "keep" }
  | { readonly kind: "warn"; readonly message: string }
  | { readonly kind: "fail"; readonly message: string };

const byCategory = (options: readonly ConfigOption[], category: string) =>
  options.find((o) => o.category === category);

/** The model is matched by its `provider/id`; an unadvertised model fails. */
export function modelStep(options: readonly ConfigOption[], modelId: string): OptionStep {
  const option = byCategory(options, "model");
  if (option === undefined) return { kind: "warn", message: "agent advertises no model option" };
  if (!option.values.includes(modelId)) {
    return { kind: "fail", message: `agent does not advertise model ${modelId}` };
  }
  return option.current === modelId
    ? { kind: "keep" }
    : { kind: "set", configId: option.id, value: modelId };
}

/** Without a `thought_level` option the agent keeps its level; an unknown value only warns. */
export function effortStep(options: readonly ConfigOption[], effort: Effort): OptionStep {
  const option = byCategory(options, "thought_level");
  if (option === undefined) return { kind: "keep" };
  if (!option.values.includes(effort)) {
    return {
      kind: "warn",
      message: `agent offers no effort ${effort}; keeping ${option.current}`,
    };
  }
  return option.current === effort
    ? { kind: "keep" }
    : { kind: "set", configId: option.id, value: effort };
}

/** One `session/set_mode` call, or a reason the mode stays as it is. */
export type ModeStep =
  | { readonly kind: "set"; readonly modeId: string }
  | { readonly kind: "keep" }
  | { readonly kind: "warn"; readonly message: string };

/** `wanted` is the profile's mode for the role; an agent that cannot offer it only warns. */
export function modeStep(modes: SessionModes | undefined, wanted: string | undefined): ModeStep {
  if (wanted === undefined) return { kind: "keep" };
  if (modes === undefined) {
    return { kind: "warn", message: `agent offers no session modes; mode ${wanted} not set` };
  }
  if (modes.current === wanted) return { kind: "keep" };
  if (!modes.available.includes(wanted)) {
    return {
      kind: "warn",
      message: `agent does not offer mode ${wanted}; keeping ${modes.current}`,
    };
  }
  return { kind: "set", modeId: wanted };
}
