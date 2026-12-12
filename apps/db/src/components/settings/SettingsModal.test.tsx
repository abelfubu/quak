// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CommandProvider,
  useCommands,
  useRegisterCommands,
  type CommandRegistry,
} from "../../lib/commands/registry";
import { KeybindProvider } from "../../lib/keybinds/manager";
import {
  PREFERENCES_STORAGE_KEY,
  PreferencesProvider,
} from "../../stores/preferences";
import { SettingsModal } from "./SettingsModal";

function Fixture(props: { onClose: () => void }) {
  useRegisterCommands(
    { id: "grid.next", title: "Next row", group: "Navigation", keys: "j", run: () => {} },
    { id: "grid.copy", title: "Copy row", group: "Clipboard", keys: "yy", run: () => {} },
    { id: "palette.open", title: "Open palette", group: "Global", keys: "Cmd+K", run: () => {} },
  );
  return <SettingsModal open={true} onClose={props.onClose} />;
}

function setup() {
  const onClose = vi.fn();
  let registry!: CommandRegistry;
  function Capture() {
    registry = useCommands();
    return <Fixture onClose={onClose} />;
  }
  render(() => (
    <CommandProvider>
      <PreferencesProvider>
        <KeybindProvider>
          <Capture />
        </KeybindProvider>
      </PreferencesProvider>
    </CommandProvider>
  ));
  return { onClose, registry };
}

const sectionHeading = () => screen.getByRole("heading", { level: 3 });

function startRecording(title: string): HTMLInputElement {
  fireEvent.click(screen.getByRole("button", { name: `Remap keybind for ${title}` }));
  return screen.getByRole("textbox", { name: `Keybind for ${title}` }) as HTMLInputElement;
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe("SettingsModal", () => {
  it("switches categories via tabs and the 1/2/3 shortcuts", () => {
    setup();
    expect(screen.getByRole("tab", { name: /Vim Keybinds/ }).getAttribute("aria-selected")).toBe("true");
    expect(sectionHeading().textContent).toBe("Vim Keybinds");

    fireEvent.click(screen.getByRole("tab", { name: /Query & Grid/ }));
    expect(sectionHeading().textContent).toBe("Query & Grid");
    expect(screen.getByText("Default row limit")).not.toBeNull();
    expect(screen.getByText("Enabled")).not.toBeNull();

    fireEvent.keyDown(sectionHeading(), { key: "2" });
    expect(sectionHeading().textContent).toBe("Appearance & Themes");
    fireEvent.click(screen.getByRole("button", { name: /GitHub Light/ }));
    expect(document.documentElement.dataset.theme).toBe("light");

    fireEvent.keyDown(sectionHeading(), { key: "1" });
    expect(sectionHeading().textContent).toBe("Vim Keybinds");
  });

  it("toggles vim switches and persists preferences", () => {
    setup();
    const nav = screen.getByRole("switch", { name: "Modal Vim navigation" });
    expect(nav.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(nav);
    expect(nav.getAttribute("aria-checked")).toBe("false");

    const relative = screen.getByRole("switch", { name: "Relative row numbers" });
    fireEvent.click(relative);
    expect(relative.getAttribute("aria-checked")).toBe("true");

    const stored = JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY)!);
    expect(stored.vimNavigation).toBe(false);
    expect(stored.relativeRows).toBe(true);
    expect(stored.escapeCancels).toBe(true);
  });

  it("lists keybound commands and filters the table", () => {
    setup();
    for (const title of ["Next row", "Copy row", "Open palette"]) {
      expect(screen.getByText(title)).not.toBeNull();
    }
    expect(screen.getByText("Clipboard")).not.toBeNull();

    const filter = screen.getByLabelText("Filter settings");
    fireEvent.input(filter, { target: { value: "copy" } });
    expect(screen.getByText("Copy row")).not.toBeNull();
    expect(screen.queryByText("Next row")).toBeNull();

    fireEvent.input(filter, { target: { value: "zzz" } });
    expect(screen.getByText(/No keybinds match/)).not.toBeNull();
  });

  it("remaps: first keystroke replaces, modifier chords use notation, Enter applies", () => {
    const { registry } = setup();
    const input = startRecording("Next row");
    expect(input.value).toBe("j");

    fireEvent.keyDown(input, { key: "x" });
    expect(input.value).toBe("x");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(registry.get("grid.next")?.keys).toBe("x");
    expect(screen.queryByRole("textbox", { name: "Keybind for Next row" })).toBeNull();
    // Differs from defaultKeys → custom indicator.
    expect(document.body.querySelector(".settings-custom")).not.toBeNull();

    const again = startRecording("Next row");
    expect(again.value).toBe("x");
    fireEvent.keyDown(again, { key: "p", metaKey: true });
    expect(again.value).toBe("Cmd+P");
    fireEvent.keyDown(again, { key: "Enter" });
    expect(registry.get("grid.next")?.keys).toBe("Cmd+P");
  });

  it("records plain-typing chords such as gg", () => {
    const { registry } = setup();
    const input = startRecording("Next row");
    fireEvent.keyDown(input, { key: "g" });
    expect(input.value).toBe("g");
    fireEvent.keyDown(input, { key: "g" });
    expect(input.value).toBe("gg");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(registry.get("grid.next")?.keys).toBe("gg");
  });

  it("shows conflict errors, keeps recording, and Escape cancels without closing", () => {
    const { onClose, registry } = setup();
    const input = startRecording("Next row");
    fireEvent.keyDown(input, { key: "y" });
    fireEvent.keyDown(input, { key: "y" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByText("Already assigned to Copy row")).not.toBeNull();
    expect(screen.getByRole("textbox", { name: "Keybind for Next row" })).not.toBeNull();
    expect(registry.get("grid.next")?.keys).toBe("j");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Keybind for Next row" })).toBeNull();
    expect(registry.get("grid.next")?.keys).toBe("j");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("root shortcuts: Escape blurs inputs, r resets, s saves and closes", () => {
    const { onClose, registry } = setup();
    const filter = screen.getByLabelText("Filter settings");
    filter.focus();
    fireEvent.keyDown(filter, { key: "Escape" });
    expect(document.activeElement).not.toBe(filter);
    expect(onClose).not.toHaveBeenCalled();

    // Remap, then "r" restores defaults (keys and preferences).
    const input = startRecording("Next row");
    fireEvent.keyDown(input, { key: "x" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(registry.get("grid.next")?.keys).toBe("x");
    fireEvent.click(screen.getByRole("switch", { name: "Modal Vim navigation" }));

    fireEvent.keyDown(screen.getByRole("button", { name: /Reset defaults/ }), { key: "r" });
    expect(registry.get("grid.next")?.keys).toBe("j");
    expect(
      screen.getByRole("switch", { name: "Modal Vim navigation" }).getAttribute("aria-checked"),
    ).toBe("true");

    fireEvent.keyDown(screen.getByRole("button", { name: /^Save/ }), { key: "s" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
