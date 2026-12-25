import { useEffect, type RefObject } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Where Tab moves inside a modal dialog: past the last control it wraps to the first, before the first (Shift+Tab) to
 * the last. `current` is -1 when focus is outside the dialog.
 */
export function nextFocusIndex(current: number, count: number, backwards: boolean): number {
  if (count <= 0) return -1;
  if (current < 0) return backwards ? count - 1 : 0;
  return backwards ? (current - 1 + count) % count : (current + 1) % count;
}

/**
 * Keyboard behaviour of a modal dialog (UX-A11Y-01, 25 Dec 2026): focus moves into it when it opens, Tab stays inside,
 * Escape closes it and only it (the panel underneath stays open), and focus returns to the control that opened it.
 * Escape is taken in the capture phase, before window listeners of panels underneath see it.
 */
export function useModalFocus(ref: RefObject<HTMLElement | null>, onEscape: () => void, { escapeEnabled = true }: { escapeEnabled?: boolean } = {}) {
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const box = ref.current;
    const first = box?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? box)?.focus();
    return () => {
      if (opener && opener.isConnected) opener.focus();
    };
    // Runs once per opening: the dialog's own re-renders must not move focus.
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const box = ref.current;
      if (!box) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        if (escapeEnabled) onEscape();
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = nextFocusIndex(at, items.length, e.shiftKey);
      if (next < 0) return;
      // Only wrap at the ends (or pull focus back in); the browser moves focus between inner controls itself.
      const wraps = at < 0 || (e.shiftKey ? at === 0 : at === items.length - 1);
      if (wraps) {
        e.preventDefault();
        items[next]?.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [ref, onEscape, escapeEnabled]);
}
