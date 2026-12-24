import { createEffect, For, Show } from "solid-js";
import { Badge } from "@quak/ui";
import { cx } from "@quak/ui";
import { formatCell, type CellValue, type QueryColumn } from "../../lib/sql";
import "./DataGrid.css";

export interface DataGridProps {
  columns: QueryColumn[];
  rows: CellValue[][];
  activeRow: number;
  activeCol: number;
  editable?: boolean;
  onActive: (row: number, col: number) => void;
  modifiedCells?: Set<string>;
  defaultCells?: Set<string>;
  deletedRows?: Set<number>;
  insertedRows?: Set<number>;
  editing?: boolean;
  editValue?: string;
  onEditStart?: () => void;
  onEditInput?: (value: string) => void;
  onEditCommit?: () => void;
  onEditCancel?: () => void;
  relativeRows?: boolean;
  escapeCancels?: boolean;
  ref?: (el: HTMLDivElement) => void;
}

/** Data grid display. Selection and pending edits stay in feature stores. */
export function DataGrid(props: DataGridProps) {
  let root: HTMLDivElement | undefined;
  let editor: HTMLInputElement | undefined;
  let previousCell: HTMLElement | null = null;
  let previousRow: HTMLElement | null = null;

  // Update only the previous and current selections. Per-cell reactive
  // selectors would re-run rows × columns times for every j/k/h/l press.
  createEffect(() => {
    const rows = props.rows;
    const columns = props.columns;
    const row = props.activeRow;
    const col = props.activeCol;
    const editing = Boolean(props.editing);
    if (!rows.length || !columns.length) return;
    const cell = root?.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`);
    if (!root || !cell) return;

    previousCell?.classList.remove("data-grid-cell-active", "data-grid-cell-editing");
    if (previousCell) previousCell.tabIndex = -1;
    previousRow?.classList.remove("data-grid-row-active");
    previousRow?.setAttribute("aria-selected", "false");

    cell.classList.add("data-grid-cell-active");
    cell.classList.toggle("data-grid-cell-editing", editing);
    cell.tabIndex = 0;
    const rowElement = cell.closest("tr");
    rowElement?.classList.add("data-grid-row-active");
    rowElement?.setAttribute("aria-selected", "true");
    previousCell = cell;
    previousRow = rowElement;

    if (editor && editing) {
      editor.style.left = `${cell.offsetLeft}px`;
      editor.style.top = `${cell.offsetTop}px`;
      editor.style.width = `${cell.offsetWidth}px`;
    }

    cell.scrollIntoView({ block: "nearest", inline: "nearest" });

    // Account for the sticky header as well as the scrollable viewport.
    // Without this offset, the first row can remain hidden below the header.
    const headerHeight = root.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    if (rowElement) {
      const rowTop = rowElement.offsetTop;
      const rowBottom = rowTop + rowElement.offsetHeight;
      const visibleTop = root.scrollTop + headerHeight;
      const visibleBottom = root.scrollTop + root.clientHeight;
      if (rowTop < visibleTop) root.scrollTop = rowTop - headerHeight;
      else if (rowBottom > visibleBottom) root.scrollTop = rowBottom - root.clientHeight;
    }

    // scrollIntoView does not account for the sticky row-number column.
    // The first data column must never remain hidden underneath it.
    if (col === 0) {
      root.scrollLeft = 0;
      return;
    }
    const stickyWidth = root.querySelector(".data-grid-row-number")?.getBoundingClientRect().width ?? 0;
    const hiddenBySticky = root.getBoundingClientRect().left + stickyWidth - cell.getBoundingClientRect().left;
    if (hiddenBySticky > 0) root.scrollLeft -= hiddenBySticky;
  });

  return (
    <div
      ref={(el) => {
        root = el;
        props.ref?.(el);
      }}
      class="data-grid"
      tabIndex={0}
      role="grid"
      aria-label="Query results"
      aria-rowcount={props.rows.length}
      aria-colcount={props.columns.length + 1}
      aria-readonly={!props.editable}
    >
      <table class="data-grid-table">
        <thead>
          <tr>
            <th class="data-grid-row-number" aria-label="Row number">#</th>
            <For each={props.columns}>
              {(column, col) => (
                <th
                  class={cx("data-grid-head-cell", col() === props.activeCol && "data-grid-col-active")}
                  scope="col"
                >
                  <span class="data-grid-column-name">{column.name}</span>
                  <Badge mono>{column.dataType.toUpperCase()}</Badge>
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={props.rows}>
            {(row, rowIndex) => (
              <tr
                class={cx(
                  rowIndex() === props.activeRow && "data-grid-row-active",
                  props.deletedRows?.has(rowIndex()) && "data-grid-row-deleted",
                  props.insertedRows?.has(rowIndex()) && "data-grid-row-inserted",
                )}
                aria-selected={rowIndex() === props.activeRow}
              >
                <td class="data-grid-row-number">
                    {props.relativeRows && rowIndex() !== props.activeRow
                      ? Math.abs(rowIndex() - props.activeRow)
                      : rowIndex() + 1}
                  </td>
                <For each={props.columns}>
                  {(_column, colIndex) => {
                    const index = colIndex();
                    const value = row[index] ?? null;
                    const isDefault = props.defaultCells?.has(`${rowIndex()}:${index}`) ?? false;
                    const formatted = isDefault ? "DEFAULT" : formatCell(value);
                    return (
                      <td
                        data-cell={`${rowIndex()}:${index}`}
                        class={cx(
                          "data-grid-cell",
                          value === null && !isDefault && "data-grid-cell-null",
                          isDefault && "data-grid-cell-default",
                          props.modifiedCells?.has(`${rowIndex()}:${index}`) && "data-grid-cell-modified",
                        )}
                        tabIndex={-1}
                        onClick={() => props.onActive(rowIndex(), index)}
                        onDblClick={() => props.onEditStart?.()}
                        title={formatted}
                      >
                        <span class="data-grid-cell-value">{formatted}</span>
                      </td>
                    );
                  }}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Show when={props.editing}>
        <input
          ref={(element) => {
            editor = element;
            queueMicrotask(() => {
              element.focus();
              element.select();
            });
          }}
          class="data-grid-editor data-grid-editor-overlay"
          aria-label={`Edit ${props.columns[props.activeCol]?.name ?? "cell"}`}
          value={props.editValue ?? ""}
          spellcheck={false}
          onInput={(event) => props.onEditInput?.(event.currentTarget.value)}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              event.preventDefault();
              props.onEditCommit?.();
            } else if (event.key === "Escape") {
              event.preventDefault();
              (props.escapeCancels === false ? props.onEditCommit : props.onEditCancel)?.();
            }
          }}
        />
      </Show>
    </div>
  );
}
