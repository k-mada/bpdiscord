@../tars/AGENTS.md
@AGENTS.md

# Claude Code

The first import holds the shared tars rules and the second this project's; `AGENTS.md` overrides tars where they differ. Only add content here that applies to Claude Code and to nothing else. The tars Claude Code plugin (`claude plugin install tars@tars`) supplies the comment-ceiling, main-branch and `bd prime` hooks.

- A11y skills: for `.tsx` work involving interactive controls, forms, dialogs, focus management, or ARIA roles — including promoting `jsx-a11y` rules from `warn` to `error` — invoke the `fixing-accessibility` skill before editing. Use `accessibility` instead for a full-page WCAG 2.2 audit. Neither is vendored; install per machine with `npx skills add ibelick/ui-skills@fixing-accessibility -g -y` and `npx skills add addyosmani/web-quality-skills@accessibility -g -y`, and skip the step if they're absent rather than blocking. **Repo conventions outrank both**: their contrast advice doesn't know about the `letterboxd-*` tokens, and their "prefer established accessible primitives" guidance doesn't override an existing hand-rolled widget — fix it in place, don't pull in a component library.

<!-- bd writes a BEADS INTEGRATION block into both CLAUDE.md and AGENTS.md. Only
     AGENTS.md needs it. If `bd setup claude` re-adds one below, delete it rather
     than letting the two copies drift. -->
