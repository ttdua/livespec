type LinkClick = Pick<
  MouseEvent,
  "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented" | "preventDefault"
>;

/**
 * Runs `open` instead of following the link on a plain left click. A modified or other click keeps
 * the browser's behaviour, such as opening a new tab.
 */
export function openOnPlainClick(event: LinkClick, open: () => void): void {
  const { button, metaKey, ctrlKey, shiftKey, altKey, defaultPrevented } = event;
  if (button !== 0 || metaKey || ctrlKey || shiftKey || altKey || defaultPrevented) return;
  event.preventDefault();
  open();
}
