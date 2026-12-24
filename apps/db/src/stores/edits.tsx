import { createContext, useContext, type JSX } from "solid-js";
import { createStore } from "solid-js/store";
import {
  pendingDeleteId,
  pendingEditId,
  sameCell,
  upsertPendingEdit,
  upsertPendingInsertValue,
  type PendingDelete,
  type PendingEdit,
  type PendingInsert,
  type PendingInsertValue,
} from "../lib/edits";

export interface TableRef {
  connId: string;
  schema: string;
  table: string;
}

function createEditsStore() {
  const [state, setState] = createStore<PendingEdit[]>([]);
  const [deletions, setDeletions] = createStore<PendingDelete[]>([]);
  const [insertions, setInsertions] = createStore<PendingInsert[]>([]);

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
    insertionsForTable(ref: TableRef): PendingInsert[] {
      return insertions.filter(
        (input) => input.connId === ref.connId && input.schema === ref.schema && input.table === ref.table,
      );
    },
    stageInsert(input: Omit<PendingInsert, "id">) {
      const id = crypto.randomUUID();
      setInsertions((current) => [...current, { ...input, id }]);
      return id;
    },
    stageInsertValue(id: string, input: PendingInsertValue) {
      setInsertions((current) => current.map((insert) => insert.id === id ? upsertPendingInsertValue(insert, input) : insert));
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
      setInsertions((current) => current.filter((item) => item.id !== id));
    },
    discardCommitted(inputs: Array<PendingEdit | PendingDelete | PendingInsert>) {
      const submitted = new Map(inputs.map((input) => [input.id, JSON.stringify(input)]));
      const unchanged = (item: PendingEdit | PendingDelete | PendingInsert) => submitted.get(item.id) !== JSON.stringify(item);
      setState((current) => current.filter(unchanged));
      setDeletions((current) => current.filter(unchanged));
      setInsertions((current) => current.filter(unchanged));
    },
    discardTable(ref: TableRef) {
      const ids = new Set(this.forTable(ref).map((edit) => edit.id));
      setState((edits) => edits.filter((edit) => !ids.has(edit.id)));
      setDeletions((current) => current.filter((item) => !(
        item.connId === ref.connId && item.schema === ref.schema && item.table === ref.table
      )));
      setInsertions((current) => current.filter((item) => !(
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
