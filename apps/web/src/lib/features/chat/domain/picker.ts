export type PickerState = {
  readonly open: boolean;
  readonly index: number;
  readonly count: number;
};
export type PickerKey = "ArrowUp" | "ArrowDown" | "Enter" | "Tab" | "Escape";
export type PickerStep = { readonly state: PickerState; readonly action?: "choose" | "close" };

const wrap = (index: number, count: number): number => (count === 0 ? 0 : (index + count) % count);

/**
 * Keyboard of the mention picker. A closed picker ignores every key, so `Enter` sends and `Esc`
 * reaches the dialog; an open one chooses on `Enter`/`Tab` and closes on `Esc` only.
 */
export function pickerReducer(state: PickerState, key: PickerKey): PickerStep {
  if (!state.open) return { state };
  if (key === "ArrowDown")
    return { state: { ...state, index: wrap(state.index + 1, state.count) } };
  if (key === "ArrowUp") return { state: { ...state, index: wrap(state.index - 1, state.count) } };
  if (key === "Escape") return { state: { ...state, open: false }, action: "close" };
  return state.count === 0 ? { state } : { state, action: "choose" };
}
