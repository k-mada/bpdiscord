import { useEffect, useRef } from "react";

/** Calls `onEscape` for an Escape key anywhere while `enabled` (WCAG 1.4.13 dismissal). */
export const useDocumentEscape = (enabled: boolean, onEscape: () => void) => {
  const latest = useRef(onEscape);
  latest.current = onEscape;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") latest.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
};
