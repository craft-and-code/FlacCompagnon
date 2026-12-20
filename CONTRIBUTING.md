# Contributing to FlacCompagnon

Read [AGENTS.md](AGENTS.md) for the architecture, coding conventions, and verification commands. These conventions apply to all contributions.

## Desktop interface

- Start with the controls already available in `@phemios/ui`. Use a shared component when it supports the interaction, and keep FlacCompagnon's layout and colour choices in local styles and theme tokens.
- If an existing shared control needs a change that applies to both apps, make it in Phémios `packages/ui` and update FlacCompagnon's tracked snapshot using the [shared UI workflow](docs/shared-ui.md).
- Keep FlacCompagnon-specific behaviour in the app. If an interaction needs a local component because the shared package has no suitable control, mention that choice in the pull request.
- For a UI pull request, describe the affected states you tested and include a screenshot or short recording when it helps review a visual change.
