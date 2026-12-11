import { createContext, useContext, type JSX } from "solid-js";
import { createStore } from "solid-js/store";
import {
  pendingDeleteId,
  pendingEditId,
  sameCell,
  upsertPendingEdit,
  type PendingDelete,
  type PendingEdit,
} from "../lib/edits";

export interface TableRef {
  connId: string;
  schema: string;
  table: string;
}

function createEditsStore() {
  const [state, setState] = createStore<PendingEdit[]>([]);
  const [deletions, setDeletions] = createStore<PendingDelete[]>([]);

  return {
    state,
    forTable(ref: TableRef): PendingEdit[] {
      return state.filter(
        (edit) =>
          edit.connId === ref.connId && edit.schema === ref.schema && edit.table === ref.table,
      );
    },
    deletionsForTable(ref: TableRef): PendingDelete[] {
      return deletions.filter(
        (input) => input.connId === ref.connId && input.schema === ref.schema && input.table === ref.table,
      );
    },
    stage(input: Omit<PendingEdit, "id">) {
      setState((edits) => upsertPendingEdit([...edits], input));
      return pendingEditId(input);
    },
    stageDelete(input: Omit<PendingDelete, "id">) {
      const id = pendingDeleteId(input);
      setState((current) => current.filter((edit) => !(
        edit.connId === input.connId && edit.schema === input.schema && edit.table === input.table &&
        edit.pkColumn === input.pkColumn && sameCell(edit.pkValue, input.pkValue)
      )));
      setDeletions((current) => [...current.filter((item) => item.id !== id), { ...input, id }]);
      return id;
    },
    discard(id: string) {
      setState((edits) => edits.filter((edit) => edit.id !== id));
      setDeletions((current) => current.filter((item) => item.id !== id));
    },
    discardMany(ids: string[]) {
      const removed = new Set(ids);
      setState((edits) => edits.filter((edit) => !removed.has(edit.id)));
      setDeletions((current) => current.filter((item) => !removed.has(item.id)));
    },
    discardTable(ref: TableRef) {
      const ids = new Set(this.forTable(ref).map((edit) => edit.id));
      setState((edits) => edits.filter((edit) => !ids.has(edit.id)));
      setDeletions((current) => current.filter((item) => !(
        item.connId === ref.connId && item.schema === ref.schema && item.table === ref.table
      )));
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
