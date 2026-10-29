# Phémios shared UI

Canonical sources live in Phémios at `packages/ui/`. Phémios and its Storybook import these SolidJS presentation components directly. FlacCompagnon consumes a checked, versioned source snapshot through `@phemios/ui`, with matching Solid and Lucide peer dependencies. Neither consumer needs the other checkout to build.

Import `tokens.css` once before application styles. Components own their CSS and accept explicit presentation props, native button attributes and callbacks. They never import accounts, audio engines, Tauri or application state. The single anthracite/lime palette follows Phémios, independently of OS appearance.

`Button`, `IconButton` and `PlayButton` retain native keyboard/disabled semantics. Pending playback cancellation is an explicit `stop` state; busy form submission disables its button. `StatusBadge` keeps evidence colours separate from the brand accent. `DropHint` only presents a native drop invitation; the host owns routing and hit testing.

The Phémios explorer's `Shared UI/Companions` scenarios document the same implementations used by the applications, including FlacCompagnon's detection badges and native-drop invitation.

## Presentation parameters

`Button` accepts `tone` (`primary`, `secondary`, `ghost`, `danger`), `icon`, `busy`, native attributes, `class` and `style`. `PlayButton` accepts `state`, `label`, native attributes, `class` and `style`. Both inherit the host palette (`--accent`, `--accent-text`, `--surface-raised`) and size/radius tokens.

Override `--button-background`, `--button-color`, `--button-border`, `--button-hover-background`, `--button-hover-color` and `--button-hover-border` on an instance or a containing region to customize its states. Primary buttons invert their fill/foreground on hover; disabled buttons retain their disabled appearance. Storybook exposes host accent and hover colors as controls.
