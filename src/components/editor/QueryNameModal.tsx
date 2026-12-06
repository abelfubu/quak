import { createEffect, createSignal, on } from "solid-js";
import { Button, Input, Modal } from "../ui";

/** Shared save/rename dialog for persisted SQL queries. */
export function QueryNameModal(props: {
  open: boolean;
  title: string;
  initialName: string;
  confirmLabel: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = createSignal("");

  createEffect(
    on(
      () => props.open,
      (open) => {
        if (open) setName(props.initialName.replace(/\.sql$/i, ""));
      },
    ),
  );

  const submit = () => {
    if (name().trim()) props.onSubmit(name());
  };

  return (
    <Modal
      open={props.open}
      title={props.title}
      onClose={props.onClose}
      width={400}
      footer={
        <>
          <Button variant="ghost" onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name().trim()} onClick={submit}>
            {props.confirmLabel}
          </Button>
        </>
      }
    >
      <Input
        label="Query name"
        hint="The .sql extension is added automatically."
        value={name()}
        onInput={(event) => setName(event.currentTarget.value)}
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.stopPropagation();
          submit();
        }}
      />
    </Modal>
  );
}
