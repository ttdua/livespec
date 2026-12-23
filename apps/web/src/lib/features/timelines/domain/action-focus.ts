export type ActionFocus = Readonly<{
  /** The action button that had the focus before the update, if one had. */
  focused: "none" | "shown" | "vanished";
  /** Some action is still offered. */
  hasGroup: boolean;
}>;

/** Where the focus goes once the offered actions changed; it only moves off a vanished button. */
export function focusAfterUpdate({ focused, hasGroup }: ActionFocus): "keep" | "group" | "heading" {
  if (focused !== "vanished") return "keep";
  return hasGroup ? "group" : "heading";
}
