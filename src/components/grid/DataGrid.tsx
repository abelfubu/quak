import { createEffect, For } from "solid-js";
import { Badge } from "../ui";
import { cx } from "../ui/cx";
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

  // Keep the active cell visible after keyboard navigation.
  createEffect(() => {
    const row = props.activeRow;
    const col = props.activeCol;
    const cell = root?.querySelector(`[data-cell="${row}:${col}"]`);
    if (!root || !cell) return;
    cell.scrollIntoView({ block: "nearest", inline: "nearest" });

    // Account for the sticky header as well as the scrollable viewport.
    // Without this offset, the first row can remain hidden below the header.
    const rowElement = cell.closest("tr");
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
                class={cx(rowIndex() === props.activeRow && "data-grid-row-active")}
                aria-selected={rowIndex() === props.activeRow}
              >
                <td class="data-grid-row-number">
                    {props.relativeRows && rowIndex() !== props.activeRow
                      ? Math.abs(rowIndex() - props.activeRow)
                      : rowIndex() + 1}
                  </td>
                <For each={props.columns}>
                  {(column, colIndex) => {
                    const value = () => row[colIndex()] ?? null;
                    const active = () =>
                      rowIndex() === props.activeRow && colIndex() === props.activeCol;
                    return (
                      <td
                        data-cell={`${rowIndex()}:${colIndex()}`}
                        class={cx(
                          "data-grid-cell",
                          active() && "data-grid-cell-active",
                          active() && props.editing && "data-grid-cell-editing",
                          value() === null && "data-grid-cell-null",
                          props.modifiedCells?.has(`${rowIndex()}:${colIndex()}`) && "data-grid-cell-modified",
                        )}
                        tabIndex={active() ? 0 : -1}
                        onClick={() => props.onActive(rowIndex(), colIndex())}
                        onDblClick={() => props.onEditStart?.()}
                        title={formatCell(value())}
                      >
                        {props.editing && active() ? (
                          <input
                            ref={(el) => queueMicrotask(() => {
                              el.focus();
                              el.select();
                            })}
                            class="data-grid-editor"
                            aria-label={`Edit ${column.name}`}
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
                        ) : (
                          <span class="data-grid-cell-value">{formatCell(value())}</span>
                        )}
                      </td>
                    );
                  }}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}
