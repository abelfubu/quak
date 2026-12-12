# `@quak/keybinds`

Pure key-sequence parsing and Vim-aware dispatch. This package has no SolidJS, DOM, Tauri, or application-store dependency.

```ts
import { createEngine, parseKeys } from "@quak/keybinds";
```

The application owns scopes, command registration, preferences, and focus. This package only parses bindings and dispatches commands.
