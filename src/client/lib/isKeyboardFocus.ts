/** True when focus came from the keyboard; jsdom throws on `:focus-visible`, so false there. */
export const isKeyboardFocus = (element: HTMLElement): boolean => {
  try {
    return element.matches(":focus-visible");
  } catch {
    return false;
  }
};
