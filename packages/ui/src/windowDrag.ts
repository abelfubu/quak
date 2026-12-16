export function startWindowDrag(event: MouseEvent) {
  if (event.button !== 0) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest("button, a, input, textarea, select, label, [role=button], [role=tab], [contenteditable=true]")) return;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (command: string) => Promise<unknown> } }).__TAURI_INTERNALS__;
  if (!internals) return;
  event.preventDefault();
  void internals.invoke("plugin:window|start_dragging");
}
