---
name: "Quak db"
description: "Keyboard-first, GitHub Dark-inspired design system for a Tauri + SolidJS PostgreSQL desktop workspace."
---

## Overview

Quak db is a keyboard-first PostgreSQL client built with Tauri and SolidJS for backend engineers, database administrators, and full-stack developers who live in the terminal and VS Code. The interface feels crisp, technical, and immediate—combining the spatial discipline of modern VS Code with a GitHub Dark-inspired surface hierarchy. Every surface is calibrated for long-horizon readability without halation, using low-contrast structural hairlines, tabular monospace data cells, and unmistakable Vim mode indicators.

## Colors

The palette is anchored in GitHub Dark's cool obsidian neutrals (`#0D1117` / `#10141A`) and a crisp, vibrant orange (`#C2410C` / `#FB923C`), paired with semantic status tokens for connection health, Vim mode states, and inline edit feedback. Dark mode is the primary default polarity, while full light-mode tokens are defined for theme switching.

- **Primary & Primary Container:** Drives active focus rings, selected table rows, active cell cursors, and primary query actions.
- **Secondary & Tertiary:** Supports schema badges, foreign-key links, and Vim mode accents (`NORMAL`, `INSERT`, `VISUAL`).
- **Surface Hierarchy:** Steps outward from `#0A0E14` (deep editor well) through `#10141A` (canvas) and `#181C22` / `#1C2026` (sidebars, row inspector, and toolbars) to `#262A31` (menus and active tabs).
- **Status Tokens:** `success` (`#238636`) indicates live Postgres connections and committed edits; `warning` (`#9E6A03`) flags unsaved cell mutations; `error` (`#FFB4AB` / `#BA1A1A`) highlights SQL syntax errors or constraint violations.

```yaml
colors:
  success: "#238636"
  on-success: "#FFFFFF"
  warning: "#9E6A03"
  on-warning: "#FFFFFF"
  light:
    primary: "#C2410C"
    on-primary: "#FFFFFF"
    primary-container: "#9A3412"
    on-primary-container: "#FFFFFF"
    secondary: "#8F4D27"
    on-secondary: "#FFFFFF"
    secondary-container: "#FFEDD5"
    on-secondary-container: "#431407"
    tertiary: "#006398"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#0284C7"
    on-tertiary-container: "#131313"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F8F9FF"
    on-background: "#181C22"
    surface: "#F8F9FF"
    surface-dim: "#D7DAE3"
    surface-bright: "#F8F9FF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F1F3FC"
    surface-container: "#EBEEF7"
    surface-container-high: "#E5E8F1"
    surface-container-highest: "#DFE2EB"
    on-surface: "#181C22"
    surface-variant: "#F4E8DF"
    on-surface-variant: "#414754"
    outline: "#727785"
    outline-variant: "#DCE1EE"
    inverse-surface: "#2D3137"
    inverse-on-surface: "#EEF0F9"
    inverse-primary: "#FDBA74"
  dark:
    primary: "#FB923C"
    on-primary: "#1A0900"
    primary-container: "#C2410C"
    on-primary-container: "#FFFFFF"
    secondary: "#FDBA74"
    on-secondary: "#2E1200"
    secondary-container: "#4A2208"
    on-secondary-container: "#FFEDD5"
    tertiary: "#7DD3FC"
    on-tertiary: "#003351"
    tertiary-container: "#0369A1"
    on-tertiary-container: "#E0F2FE"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#10141A"
    on-background: "#DFE2EB"
    surface: "#10141A"
    surface-dim: "#10141A"
    surface-bright: "#353940"
    surface-container-lowest: "#0A0E14"
    surface-container-low: "#181C22"
    surface-container: "#1C2026"
    surface-container-high: "#262A31"
    surface-container-highest: "#31353C"
    on-surface: "#DFE2EB"
    surface-variant: "#362C25"
    on-surface-variant: "#C1C6D6"
    outline: "#8B909F"
    outline-variant: "#262C36"
    inverse-surface: "#DFE2EB"
    inverse-on-surface: "#2D3137"
    inverse-primary: "#C2410C"
```

## Typography

Quak db uses a two-font technical pairing from the Geist superfamily: **Geist** for workspace headers, UI chrome, sidebar labels, and inspector metadata, and **Geist Mono** for SQL filters, grid cells, JSON row previews, and Vim keybind hints. All numeric columns, row indices, and execution timings use `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Geist"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Geist"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Geist"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Geist"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.1px
  title-md:
    fontFamily: "Geist"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-md:
    fontFamily: "Geist"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Geist"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Geist"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Geist"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.4px
  mono-md:
    fontFamily: "Geist Mono"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Geist Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
  mono-xs:
    fontFamily: "Geist Mono"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.2px
```

## Layout & Spacing

The desktop workspace uses a **Fluid Full-Bleed IDE Grid** engineered for `1280px+` viewports: a 48px activity rail on the left, a collapsible schema/table explorer sidebar (`240px–280px`), a central query-filter and data-grid pane (`1fr`), a right-hand Row Preview inspector (`340px–380px`), and a 28px Vim status bar anchored at the bottom. A 4px base grid governs all internal padding, cell heights, and toolbar gaps so dense data stays aligned.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 16px
```

## Elevation & Depth

PgVim avoids drop shadows on docked IDE panes. Hierarchy is established through **tonal surface stepping** (`surface-container-lowest` → `surface-container-low` → `surface-container` → `surface-container-high`) separated by `1px` `outline-variant` hairlines. Active cells and focused panes use crisp `1px` or `2px` `primary` / `primary-container` focus rings rather than glow effects.

## Shapes

The geometry is clean and softly rounded, pairing modern VS Code restraint with approachable corner radii. Keycaps and compact pills use `6px` (`sm`), buttons, inputs, and table items use `8px` (`DEFAULT`), while inspector panels and command palettes use `10px` (`md`) or `14px` (`lg`).

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 10px
  lg: 14px
  full: 9999px
```

## Motion & Micro-interaction

Interactions feel instantaneous and mechanical. Vim cursor moves (`h/j/k/l`), cell selection, and mode switches happen immediately or within `80ms`. Drawers, row preview updates, and theme switches settle within `150ms` using `ease-out` without decorative bounce. Respect `prefers-reduced-motion` at all times.

```yaml
motion:
  state-change:
    duration: 80ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 120ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

Copy is **concise, technical, and unambiguous**. Labels use sentence case for prose and uppercase monospace for Vim mode pills (`NORMAL`, `INSERT`, `VISUAL`) and SQL type tags (`UUID`, `TIMESTAMPTZ`, `JSONB`). Action labels name the exact operation (`Run query`, `Copy as JSON`, `Commit 1 edit`). Empty states explain how to act with a keyboard shortcut (`Press / to filter or Cmd+K for tables`). Timestamps use ISO-8601 (`2026-12-05 11:24:08 UTC`), and query durations display in milliseconds (`14.2 ms`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-status`, `badge-success`, `badge-warning`, `badge-error`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-primary-disabled`, `button-secondary`, `button-icon`, `button-with-icon`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-text-error`, `input-field-icon`
- **Kbd** → `@components/kbd.html` — `kbd-default`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`, `typography-mono`
