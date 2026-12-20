# @quak/keybinds

Pure keyboard and keybinding primitives: tokenization, matching, scope-aware binding resolution, and lookup tables.

The visual `KeybindSheet` lives in `@quak/ui` because it is a UI primitive. Applications provide their own command registry and category mapping. `@quak/db` uses this adapter pattern; Quak HTTP can supply its HTTP commands without changing the shared component.

```tsx
import { KeybindSheet } from "@quak/ui";

<KeybindSheet
  open={helpOpen()}
  onClose={() => setHelpOpen(false)}
  commands={commands}
  run={runCommand}
  groups={["Navigation", "Requests", "Global"]}
/>;
```
