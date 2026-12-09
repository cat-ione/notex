// Keys in a dialog that has keys of its own (Enter saves the PDF, restores the version).

/** Enter or Space on a button, link or list reached with the keyboard: it's pressed, the dialog's own key isn't. */
export function pressesFocused(e: KeyboardEvent): boolean {
  if (e.key !== 'Enter' && e.key !== ' ') return false;
  const t = e.target;
  return t instanceof Element && t.matches('button, a[href], select, summary') && t.matches(':focus-visible');
}

/**
 * Tab in an open dialog goes round its own buttons and fields, not out to the page behind it.
 * True: it was moved here. (Not in one marked `data-own-tab`, which uses Tab itself: the settings,
 * and the graph window, whose formulas take the keys as the note's own do.)
 */
export function keepTabIn(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  const dialog = [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]')].at(-1);
  if (!dialog || dialog.hasAttribute('data-own-tab')) return false;
  const stops = [...dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], summary, [tabindex]')].filter((x) => x.tabIndex >= 0 && !(x as HTMLButtonElement).disabled && x.getClientRects().length > 0);
  const at = document.activeElement, first = stops[0], last = stops.at(-1);
  if (!first || !last) return false;
  // (the browser moves it between them)
  if (dialog.contains(at) && at !== dialog && at !== (e.shiftKey ? first : last)) return false;
  e.preventDefault();
  e.stopPropagation();
  (e.shiftKey ? last : first).focus();
  return true;
}
