import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Theme spacing names (index.css @theme --spacing-*) must be listed here, or
// tailwind-merge does not see min-h-control and h-8 as a conflict.
const twMerge = extendTailwindMerge({
  extend: { theme: { spacing: ["control"] } },
});

// tailwind-merge resolves conflicting utilities, so a caller's class beats the
// base style it collides with.
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
