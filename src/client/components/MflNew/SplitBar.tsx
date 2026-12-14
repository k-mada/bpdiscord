import { useState } from "react";
import { useDocumentEscape } from "../../hooks/useDocumentEscape";
import { isKeyboardFocus } from "../../lib/isKeyboardFocus";

const pct = (value: number, of: number) => `${of > 0 ? Math.max(0, (value / of) * 100) : 0}%`;

/** Viewport anchor above the bar; a fixed panel escapes the table's clipping scroll box. */
const anchorAbove = (el: HTMLElement) => {
  const box = el.getBoundingClientRect();
  return { left: box.left + box.width / 2, bottom: window.innerHeight - box.top };
};

/** Box office vs awards as one bar scaled to `scale`, with a hover/focus tooltip of both counts. */
const SplitBar = ({
  boxOffice,
  awards,
  scale,
}: {
  boxOffice: number;
  awards: number;
  scale: number;
}) => {
  const [anchor, setAnchor] = useState<{ left: number; bottom: number } | null>(null);
  const close = () => setAnchor(null);
  useDocumentEscape(anchor !== null, close);

  return (
    <span
      role="img"
      tabIndex={0}
      aria-label={`Box office: ${boxOffice} points, awards: ${awards} points`}
      className="relative inline-flex"
      onMouseEnter={(event) => setAnchor(anchorAbove(event.currentTarget))}
      onMouseLeave={close}
      onFocus={(event) => {
        if (isKeyboardFocus(event.currentTarget)) setAnchor(anchorAbove(event.currentTarget));
      }}
      onBlur={close}
    >
      <span className="flex h-2 w-32 overflow-hidden rounded-full bg-letterboxd-bg-tertiary">
        <span data-segment className="bg-letterboxd-accent" style={{ width: pct(boxOffice, scale) }} />
        <span data-segment className="bg-letterboxd-warning" style={{ width: pct(awards, scale) }} />
      </span>
      {anchor && (
        // Padding, not margin, so the pointer can cross the gap into the panel (WCAG 1.4.13).
        <span
          data-testid="split-tooltip"
          aria-hidden="true"
          className="fixed z-50 -translate-x-1/2 pb-2"
          style={anchor}
        >
          <span className="block whitespace-nowrap rounded-sm border border-letterboxd-border-light bg-letterboxd-bg-tertiary px-2 py-1 type-caption text-letterboxd-text-primary shadow-letterboxd">
            <span className="block">Box office: {boxOffice} points</span>
            <span className="block">Awards: {awards} points</span>
          </span>
        </span>
      )}
    </span>
  );
};

export default SplitBar;
