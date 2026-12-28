/**
 * The jsx-a11y block both workspaces lint `.tsx` with. Each workspace passes its own copy of the plugin,
 * because the root has no node_modules.
 */
export function a11yTsx(jsxA11y) {
  // Severity-only override: a bare string would drop recommended's options, and several rules'
  // schema defaults are far wider than what recommended sets.
  const errors = Object.fromEntries(
    Object.entries(jsxA11y.flatConfigs.recommended.rules).map(([rule, config]) => [
      rule,
      Array.isArray(config) ? ["error", ...config.slice(1)] : "error",
    ]),
  );
  // Every rule is an error. No list of PROTECTED files: an unmatched flat-config
  // `files` pattern is silent, so a rename once downgraded one to `warn`.
  return {
    files: ["**/*.tsx"],
    ...jsxA11y.flatConfigs.recommended,
    rules: {
      ...errors,
      // Deprecated in favour of label-has-associated-control, which is also in
      // recommended; keeping both reports every label twice.
      "jsx-a11y/label-has-for": "off",
      // Defaults only inspect onMouseOver/onMouseOut; hover-revealed content here uses onMouseEnter/onMouseLeave.
      "jsx-a11y/mouse-events-have-key-events": [
        "error",
        { hoverInHandlers: ["onMouseOver", "onMouseEnter"], hoverOutHandlers: ["onMouseOut", "onMouseLeave"] },
      ],
    },
  };
}
