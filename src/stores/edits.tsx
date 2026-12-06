import { createContext, useContext, type JSX } from "solid-js";
import { createStore } from "solid-js/store";
import {
  pendingEditId,
  upsertPendingEdit,
  type PendingEdit,
} from "../lib/edits";

export interface TableRef {
  connId: string;
  schema: string;
  table: string;
}

function createEditsStore() {
  const [state, setState] = createStore<PendingEdit[]>([]);

  return {
    state,
    forTable(ref: TableRef): PendingEdit[] {
      return state.filter(
        (edit) =>
          edit.connId === ref.connId && edit.schema === ref.schema && edit.table === ref.table,
      );
    },
    stage(input: Omit<PendingEdit, "id">) {
      setState((edits) => upsertPendingEdit([...edits], input));
      return pendingEditId(input);
    },
    discard(id: string) {
      setState((edits) => edits.filter((edit) => edit.id !== id));
    },
    discardMany(ids: string[]) {
      const removed = new Set(ids);
      setState((edits) => edits.filter((edit) => !removed.has(edit.id)));
    },
    discardTable(ref: TableRef) {
      const ids = new Set(this.forTable(ref).map((edit) => edit.id));
      setState((edits) => edits.filter((edit) => !ids.has(edit.id)));
    },
  };
}

export type EditsStore = ReturnType<typeof createEditsStore>;
const EditsContext = createContext<EditsStore>();

export function EditsProvider(props: { children: JSX.Element }) {
  const store = createEditsStore();
  return <EditsContext.Provider value={store}>{props.children}</EditsContext.Provider>;
}

export function useEdits(): EditsStore {
  const store = useContext(EditsContext);
  if (!store) throw new Error("useEdits must be used inside EditsProvider");
  return store;
}
