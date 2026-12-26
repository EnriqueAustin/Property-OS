/** After a failed submit, moves focus to the first field marked invalid so the guest sees what is missing. */
export function focusFirstInvalid() {
  window.requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>('[aria-invalid="true"]');
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
  });
}
