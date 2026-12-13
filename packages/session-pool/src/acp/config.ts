import type { Effort } from "@livespec/contracts";
import type { ConfigOption } from "./protocol.ts";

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
