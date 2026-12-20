import { KeybindSheet as SharedKeybindSheet } from "@quak/ui";
import { useCommands } from "../../lib/commands/registry";

const GROUPS = ["Navigation", "Editing", "SQL", "Global"] as const;
type Group = (typeof GROUPS)[number];

function category(group: string): Group {
  if (["Navigation", "Focus", "Explorer", "Results", "Query", "Schema"].includes(group)) return "Navigation";
  if (["Editing", "Edits"].includes(group)) return "Editing";
  if (group === "SQL") return "SQL";
  return "Global";
}

/** Database command-registry adapter for the shared keybindings reference. */
export function KeybindSheet(props: { open: boolean; onClose: () => void }) {
  const registry = useCommands();
  return <SharedKeybindSheet
    open={props.open}
    onClose={props.onClose}
    commands={registry.commands}
    run={registry.run}
    groups={GROUPS}
    category={category}
  />;
}
