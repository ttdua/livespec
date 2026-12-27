/**
 * Whether the submit shortcut submits `answerForm`: not while the focus is in another form.
 * `focused` is `null` without focus, and its `form` is `null` outside any form.
 */
export const submitsAnswer = (focused: { form: unknown } | null, answerForm: unknown): boolean =>
  focused === null || focused.form === null || focused.form === answerForm;
