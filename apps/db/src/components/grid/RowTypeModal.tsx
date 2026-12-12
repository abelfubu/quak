import { createEffect, createSignal, on, onCleanup, onMount, Show } from "solid-js";
import { Button, Input, Kbd, Modal, Select } from "@quak/ui";
import { toast } from "../../lib/toast";
import {
  defaultRowTypeName,
  generateRowType,
  ROW_TYPE_LANGUAGES,
  type RowTypeLanguage,
} from "../../lib/rowType";
import type { CellValue, QueryColumn } from "../../lib/sql";
import "./RowTypeModal.css";

/** Generate and copy a language-native type from the active grid row. */
export function RowTypeModal(props: {
  open: boolean;
  title: string;
  columns: QueryColumn[];
  values: CellValue[];
  onClose: () => void;
}) {
  const [language, setLanguage] = createSignal<RowTypeLanguage>("typescript");
  const [name, setName] = createSignal("QueryRow");
  const [source, setSource] = createSignal("");
  const [generating, setGenerating] = createSignal(false);
  const [copying, setCopying] = createSignal(false);
  const [error, setError] = createSignal("");
  let operation = 0;
  let languageTrigger: HTMLButtonElement | undefined;
  let copyAfterSelection = false;

  // Reset the inferred name only when the popup opens. Language changes and
  // user edits must not overwrite it.
  createEffect(on(() => props.open, (open) => {
    if (open) setName(defaultRowTypeName(props.title));
  }));

  // Prepare before the copy click. Awaiting quicktype inside the click can
  // consume the browser's transient user activation for clipboard writes.
  createEffect(on(
    () => [props.open, language(), name()] as const,
    ([open, selectedLanguage, editedName]) => {
      const id = ++operation;
      setSource("");
      setError("");
      if (!open) {
        setGenerating(false);
        return;
      }
      const typeName = editedName.trim();
      if (!typeName) {
        setError("Enter a type name");
        setGenerating(false);
        return;
      }
      setGenerating(true);
      void generateRowType(props.columns, props.values, selectedLanguage, typeName)
        .then((result) => { if (id === operation) setSource(result); })
        .catch((cause) => {
          if (id === operation) setError(cause instanceof Error ? cause.message : "Type generation failed");
        })
        .finally(() => {
          if (id === operation) setGenerating(false);
        });
    },
  ));

  function selectLanguage(value: string) {
    if (value === language()) return;
    // Disable copying immediately. The old language's source must never be
    // copyable while the new target is being generated.
    operation++;
    setSource("");
    setError("");
    setGenerating(true);
    setLanguage(value as RowTypeLanguage);
  }

  async function copyType() {
    const text = source();
    if (!text || generating() || copying()) return;
    setCopying(true);
    try {
      // This must be the first awaited operation in the user gesture.
      await navigator.clipboard.writeText(text);
      const label = ROW_TYPE_LANGUAGES.find((item) => item.value === language())?.label ?? language();
      toast.success(`Type copied successfully: ${name()} (${label})`);
      props.onClose();
    } catch {
      setError("Clipboard is unavailable");
      toast.error("Clipboard is unavailable");
    } finally {
      setCopying(false);
    }
  }

  async function copyAfterLanguageSelection() {
    if (copyAfterSelection) return;
    copyAfterSelection = true;
    try {
      for (let attempt = 0; attempt < 120 && props.open; attempt++) {
        await new Promise<void>((resolve) => setTimeout(resolve, 16));
        if (!generating() && source()) {
          await copyType();
          return;
        }
      }
    } finally {
      copyAfterSelection = false;
    }
  }

  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!props.open || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      const typingName = event.target instanceof HTMLInputElement;
      if (typingName && event.key !== "Enter" && event.key !== "Escape") return;
      const listOpen = languageTrigger?.getAttribute("aria-expanded") === "true";
      // An open language list owns Enter and Escape for select/close.
      if (listOpen && (event.key === "Enter" || event.key === "Escape")) {
        // Let Kobalte handle selection/close without allowing the same event
        // to reach the modal's document-level Escape handler.
        event.preventDefault();
        if (event.key === "Enter") void copyAfterLanguageSelection();
        return;
      }
      if (event.key === "Escape" || key === "x") {
        event.preventDefault();
        event.stopPropagation();
        if (typingName && event.key === "Escape") languageTrigger?.focus();
        else props.onClose();
      } else if (key === "t") {
        event.preventDefault();
        event.stopPropagation();
        languageTrigger?.focus();
      } else if (key === "y" || event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        void copyType();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    onCleanup(() => document.removeEventListener("keydown", onKeyDown, true));
  });

  return (
    <Modal
      open={props.open}
      title="Copy row as type"
      onClose={props.onClose}
      width={440}
      footer={
        <>
          <Button variant="ghost" onClick={props.onClose}>Cancel <Kbd keys="Esc" /></Button>
          <Button variant="primary" disabled={!source() || generating() || copying()} onClick={copyType}>
            {generating() ? "Generating…" : copying() ? "Copying…" : "Copy type"} <Kbd keys="y" />
          </Button>
        </>
      }
    >
      <div class="row-type-form">
        <p class="row-type-description">Infer a type from the active row. Generation runs locally.</p>
        <Select
          class="row-type-language"
          label="Language"
          autoFocus
          triggerRef={(element) => { languageTrigger = element; }}
          value={language()}
          onChange={selectLanguage}
          options={[...ROW_TYPE_LANGUAGES]}
        />
        <Input
          class="row-type-name-input"
          label="Type name"
          value={name()}
          onInput={(event) => setName(event.currentTarget.value)}
          mono
          spellcheck={false}
          autocomplete="off"
        />
        <Show when={error()}><p class="row-type-error" role="alert">{error()}</p></Show>
      </div>
    </Modal>
  );
}
