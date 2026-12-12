import { createEffect, createSignal, on, Show } from "solid-js";
import { Button, Input, Modal, Select } from "@quak/ui";
import type { QueryScope } from "../../stores/queries";

/** Shared save/rename dialog for persisted SQL queries. */
export function QueryNameModal(props: {
  open: boolean;
  title: string;
  initialName: string;
  confirmLabel: string;
  connection?: { id: string; name: string };
  initialScope?: QueryScope;
  onSubmit: (name: string, scope?: QueryScope) => void;
  onClose: () => void;
}) {
  const [name, setName] = createSignal("");
  const [scopeKind, setScopeKind] = createSignal<"connection" | "global">("global");

  createEffect(
    on(
      () => props.open,
      (open) => {
        if (open) {
          setName(props.initialName.replace(/\.sql$/i, ""));
          setScopeKind(props.initialScope?.kind === "connection" && props.connection ? "connection" : "global");
        }
      },
    ),
  );

  const submit = () => {
    if (!name().trim()) return;
    const scope: QueryScope | undefined = props.connection
      ? scopeKind() === "connection"
        ? { kind: "connection", connectionId: props.connection.id }
        : { kind: "global" }
      : undefined;
    props.onSubmit(name(), scope);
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
      <Show when={props.connection}>
        {(connection) => (
      <Select
        label="Scope"
        value={scopeKind()}
        onChange={setScopeKind}
        options={props.connection ? [
          { value: "connection", label: `This connection · ${connection.name}` },
          { value: "global", label: "Global · all compatible connections" },
        ] : []}
      />
        )}
      </Show>
    </Modal>
  );
}
