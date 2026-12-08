// Keys in a dialog that has keys of its own (Enter saves the PDF, restores the version).

/** Enter or Space on a button, link or list reached with the keyboard: it's pressed, the dialog's own key isn't. */
export function pressesFocused(e: KeyboardEvent): boolean {
  if (e.key !== 'Enter' && e.key !== ' ') return false;
  const t = e.target;
  return t instanceof Element && t.matches('button, a[href], select, summary') && t.matches(':focus-visible');
}
