// @vitest-environment jsdom
import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { EditsProvider, useEdits, type EditsStore, type TableRef } from "./edits";

const ref: TableRef = { connId: "local", schema: "public", table: "users" };

function createStore() {
  let store!: EditsStore;
  function Harness() {
    store = useEdits();
    return null;
  }
  render(() => <EditsProvider><Harness /></EditsProvider>);
  return store;
}

afterEach(cleanup);

describe("committed edit disposal", () => {
  it("keeps drafts created or changed while a commit was in flight", () => {
    const store = createStore();
    const first = store.stageInsert({ ...ref, values: [{ column: "name", dataType: "text", value: "original" }] });
    const submitted = store.insertionsForTable(ref);
    store.stageInsertValue(first, { column: "name", dataType: "text", value: "changed later" });
    store.stageInsert({ ...ref, values: [{ column: "name", dataType: "text", value: "new later" }] });

    store.discardCommitted(submitted);
    expect(store.insertionsForTable(ref).map((insert) => insert.values[0].value)).toEqual(["changed later", "new later"]);

    store.discardCommitted(store.insertionsForTable(ref));
    expect(store.insertionsForTable(ref)).toHaveLength(0);
  });
});
