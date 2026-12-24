# `@quak/ui`

Reusable SolidJS components, styled with shared design tokens from
`@quak/ui/tokens.css` (dark default, `[data-theme="light"]` for light).
No component hardcodes colors, spacing, radii, or motion.

Import from the package barrel:

```tsx
import { Button, Modal, Kbd, createToaster, ToastHost } from "@quak/ui";
import "@quak/ui/tokens.css";
```

## Inventory

| Component | Purpose | Used by |
|---|---|---|
| `Icon` | Inline stroke icons, 24 viewBox, tree-shakeable | everywhere |
| `Button` | `primary / tonal / ghost / danger / icon`, sizes `sm / md` | forms, toolbars, modals |
| `Badge` | Type chips (`INT`, `TEXT`), constraint tags (`PRIMARY`, `FK`), status | grid header, sidebar, inspector |
| `Kbd` / `KbdHint` | Keycap rendering of binding strings (`"Cmd+K"`, `"yy"`) | status bar, menus, palette, cheat sheet, tooltips |
| `Input` / `SearchInput` / `Textarea` | Shared labels, focus, error/hint, icons, mono and multiline styling | connection form, filters, approval messages |
| `FilterInput` | Search icon + filter field + optional key hint | connection list, table explorer |
| `StatusDot` | Connected/disconnected status indicator | connection list, connection detail |
| `IconButton` | Icon-only button with required accessible label | toolbars, section actions |
| `SectionHeader` | Uppercase label + metadata + actions | list groups, schema header |
| `Select` | Kobalte combobox/listbox, typeahead, Portal positioning, visible chevron | connection form, preferences, row types |
| `Switch` | Toggle (`role="switch"`) | read-only mode, SSL |
| `Modal` / `ConfirmModal` | Dialog shell: backdrop, Esc, focus trap; optional custom confirmation content and busy guard | connection manager, cheat sheet, saved-query deletes, GH approvals |
| `Menu` | Context/dropdown menu at `{x, y}`, keyboard nav, danger items | table context menu, row actions |
| `Tooltip` | CSS-only, 400ms delay, optional `keys` hint | toolbar buttons, grid cells |
| `Tabs` | Underline tabs with icon + count badge | editor tabs, inspector sections |
| `createToaster` / `ToastHost` | Toast queue + host (bottom-right) | copy feedback, query errors |
| `Spinner` | Loading indicator | connecting, running query |
| `EmptyState` | Icon + title + description + actions | no connection, empty results |
| `JsonPreview` | Lazy Shiki GitHub-themed JSON rendering with plain fallback | JSON/JSONB inspector fields |
| `AppearanceSettings` | Identical Appearance / Theme / Light and Dark accent form for `global.yml` | every suite app |
| `applyAppearance` / `applyAccentColor` | Shared `global.yml` appearance and polarity-specific accent application | every suite app |
| `SplitPane` | Draggable + keyboard divider, `collapsed` support | sidebar, inspector, editor/grid split |
| `cx` | Class-name join helper | all components |

## Conventions

- `Select` uses `@kobalte/core` internally. Keep the wrapper API and existing
  design tokens; its Portal isolates keyboard events from background grids.

- **Keybinds as data**: anything showing a shortcut takes a binding string
  (`keys="Cmd+K"`) — never pre-rendered glyphs — so remapped keys stay correct.
- **Overlays own their keys**: `Modal`/`Menu`/`Select` handle Esc/arrows locally
  with `stopPropagation`, so the global keybind manager does not fire while
  they are open.
- **No shadows on docked surfaces**; overlays (modal, menu, select) use
  hairline borders + tonal surfaces per the design spec.
- New icon needed? Add it to the `ICONS` registry in `Icon.tsx` — do not
  inline SVGs in feature code.

## Deferred to feature slices

- `Tree` (sidebar explorer) — built with the sidebar slice
- `DataGrid` — built with the grid slice (virtualized, selection model)
- `CommandPalette` / `CheatSheet` — composed from `Modal` + `Kbd` + `Input`
- `EditorTabs` (closable, dirty dot) — composed from `Tabs` in the shell slice
