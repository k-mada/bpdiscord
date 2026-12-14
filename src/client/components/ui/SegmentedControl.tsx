import { useRef } from "react";
import { cn } from "../../lib/utils";

const NEXT = ["ArrowRight", "ArrowDown"];
const PREV = ["ArrowLeft", "ArrowUp"];

interface SegmentedControlProps<T extends string> {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
  optionClassName?: string;
}

// A radiogroup, not toggle buttons: re-pressing an active toggle is a no-op, so
// going back needed a Shift+Tab that nothing announced. Arrows move and select.
export const SegmentedControl = <T extends string>({
  label,
  options,
  value,
  onChange,
  className,
  optionClassName,
}: SegmentedControlProps<T>) => {
  const groupRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const forward = NEXT.includes(event.key);
    if (!forward && !PREV.includes(event.key)) return;
    event.preventDefault();
    const current = options.findIndex((o) => o.value === value);
    const next = (current + (forward ? 1 : -1) + options.length) % options.length;
    groupRef.current?.querySelectorAll("button")[next]?.focus();
    onChange(options[next]!.value);
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      className={cn("inline-flex rounded-lg border border-letterboxd-border overflow-hidden", className)}
    >
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onKeyDown={handleKeyDown}
            onClick={() => onChange(option.value)}
            className={cn(
              "transition-colors",
              checked
                ? "bg-letterboxd-pro text-letterboxd-bg-primary"
                : "bg-letterboxd-bg-secondary text-letterboxd-text-secondary hover:text-letterboxd-text-primary",
              optionClassName,
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
};
