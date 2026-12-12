import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { createStore } from "solid-js/store";
import {
  Button,
  FilterInput,
  IconButton,
  Input,
  Kbd,
  SectionHeader,
  Select,
  StatusDot,
} from "@quak/ui";
import { useKeybinds } from "../../lib/keybinds/manager";
import { getDialect } from "../../lib/dialect";
import { useRegisterCommands } from "../../lib/commands/registry";
import {
  useConnections,
  type ConnectionConfig,
  type ConnectionState,
} from "../../stores/connections";
import { useExplorer } from "../../stores/explorer";
import { useWorkspace } from "../../stores/workspace";
import "./ConnectionManager.css";

type Draft = Omit<ConnectionConfig, "port"> & { port: number | string };

/** Two-pane connection manager, per .ai/design/connection_manager/code.html. */
export function ConnectionManager() {
  const conns = useConnections();
  const explorer = useExplorer();
  const ws = useWorkspace();
  const keys = useKeybinds();

  const [filter, setFilter] = createSignal("");
  const [activeId, setActiveId] = createSignal<string | null>(null);
  const [draft, setDraft] = createStore<Draft>({
    // The initial blank form is already a new connection. It must have a
    // real id even when the user does not press the New button first.
    id: conns.newId(),
    name: "",
    ...conns.defaults,
  });
  const [ping, setPing] = createSignal<string | null>(null);
  const [testing, setTesting] = createSignal(false);
  let filterEl: HTMLInputElement | undefined;
  let nameEl: HTMLInputElement | undefined;
  let portEl: HTMLInputElement | undefined;

  const filtered = createMemo<ConnectionState[]>(() => {
    const q = filter().trim().toLowerCase();
    const list = conns.state.connections;
    if (!q) return list;
    return list.filter(
      (c) =>
        c.config.name.toLowerCase().includes(q) || c.config.host.toLowerCase().includes(q),
    );
  });

  const active = createMemo(() => filtered().find((c) => c.config.id === activeId()));

  const loadDraft = (config: ConnectionConfig) => {
    setDraft({ ...config });
    setPing(null);
  };

  // Default to the first connection once the list is available.
  createEffect(() => {
    const list = filtered();
    if (!activeId() && list.length > 0) {
      setActiveId(list[0].config.id);
      loadDraft(list[0].config);
    }
  });

  const select = (conn: ConnectionState) => {
    setActiveId(conn.config.id);
    loadDraft(conn.config);
  };

  const move = (delta: number) => {
    const list = filtered();
    if (list.length === 0) return;
    const idx = list.findIndex((c) => c.config.id === activeId());
    const next = list[Math.min(Math.max(idx + delta, 0), list.length - 1)];
    if (next) select(next);
  };

  const normalizedConfig = (): ConnectionConfig | null => {
    const port = Number(draft.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      ws.setStatus({ feedback: "Port must be an integer from 1 to 65535" });
      portEl?.focus();
      portEl?.select();
      return null;
    }
    return { ...draft, id: draft.id || conns.newId(), port };
  };

  const connect = () => {
    if (!draft.name) {
      nameEl?.focus();
      return;
    }
    const config = normalizedConfig();
    if (!config) return;
    setDraft("id", config.id);
    ws.setStatus({ feedback: `Connecting to ${config.name}…` });
    void (async () => {
      await conns.save(config);
      await conns.connect(conns.find(config.id)?.config ?? config);
    })().then(() => {
      const c = conns.find(config.id);
      if (c?.status === "connected") {
        // Open the workspace only after a successful connect — selecting
        // earlier would mount the explorer and fire list_schemas against a
        // connection that does not exist yet.
        explorer.select(config.id);
        ws.setStatus({ feedback: `Connected to ${config.name}` });
      } else {
        ws.setStatus({ feedback: c?.error ?? "Connection failed" });
      }
    }).catch((error) => {
      ws.setStatus({ feedback: error instanceof Error ? error.message : String(error) });
    });
  };

  const test = () => {
    const config = normalizedConfig();
    if (!config) return;
    setTesting(true);
    setPing(null);
    void conns
      .test(config)
      .then((ms) => {
        setPing(`Connected in ${ms.toFixed(1)} ms`);
        ws.setStatus({ feedback: `Ping ${draft.name}: ${ms.toFixed(1)} ms` });
      })
      .catch((e: unknown) => {
        setPing(`Failed: ${e instanceof Error ? e.message : String(e)}`);
      })
      .finally(() => setTesting(false));
  };

  const changeEngine = (engine: ConnectionConfig["engine"]) => {
    setDraft({
      engine,
      port: engine === "mysql" ? 3306 : engine === "sqlite" ? 0 : 5432,
    });
  };

  const newConnection = () => {
    // Keep the draft's id active: a null activeId would make the auto-select
    // effect immediately overwrite the draft with the first connection.
    const id = conns.newId();
    setDraft({ id, name: "", ...conns.defaults });
    setActiveId(id);
    setPing(null);
    nameEl?.focus();
    ws.setStatus({ feedback: "New connection draft" });
  };

  // Status bar: "Connection i/n".
  createEffect(() => {
    const list = filtered();
    const idx = list.findIndex((c) => c.config.id === activeId());
    ws.setStatus({ position: `Connection ${list.length ? idx + 1 : 0}/${list.length}` });
  });

  // Scope stays "editor" while focus is in form fields (insert typing);
  // these commands run in normal mode only, like the design's document handler.
  useRegisterCommands(
    {
      id: "manager.next",
      title: "Select",
      group: "Connections",
      keys: "j",
      scope: "connections",
      hint: true,
      hintLabel: "jk",
      run: () => move(1),
    },
    {
      id: "manager.prev",
      title: "Previous connection",
      group: "Connections",
      keys: "k",
      scope: "connections",
      run: () => move(-1),
    },
    {
      id: "manager.filter",
      title: "Filter connections",
      group: "Connections",
      keys: "/",
      scope: "connections",
      hint: true,
      run: () => filterEl?.focus(),
    },
    {
      id: "manager.new",
      title: "New connection",
      group: "Connections",
      keys: "n",
      scope: "connections",
      hint: true,
      run: newConnection,
    },
    {
      id: "manager.test",
      title: "Test connection",
      group: "Connections",
      keys: "t",
      scope: "connections",
      hint: true,
      run: test,
    },
    {
      id: "manager.connect",
      title: "Connect",
      group: "Connections",
      keys: "enter",
      scope: "connections",
      hint: true,
      run: connect,
    },
  );

  const field =
    (key: keyof Draft) =>
    (e: { currentTarget: HTMLInputElement | HTMLSelectElement }) =>
      setDraft(key, e.currentTarget.value as never);

  const uri = () =>
    `postgresql://${draft.username}@${draft.host}:${draft.port}/${draft.database}?sslmode=${draft.sslMode}`;

  return (
    <div
      class="cm"
      tabIndex={0}
      onFocus={() => keys.setScope("connections")}
      onClick={() => keys.setScope("connections")}
      onKeyDown={(e) => {
        // j/k navigation also while the list has DOM focus (no input focused).
        const tag = (e.target as HTMLElement).tagName;
        if (tag === "INPUT" || tag === "SELECT") {
          if (e.key === "Escape") (e.target as HTMLElement).blur();
          // Enter submits the form from any field (e.g. password).
          if (e.key === "Enter") {
            e.preventDefault();
            connect();
          }
          return;
        }
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === "j" || e.key === "ArrowDown") {
          e.preventDefault();
          move(1);
        } else if (e.key === "k" || e.key === "ArrowUp") {
          e.preventDefault();
          move(-1);
        }
      }}
    >
      {/* Left pane: saved connections */}
      <aside class="cm-list-pane">
        <div class="cm-list-toolbar">
          <FilterInput
            class="cm-search"
            ref={(el) => (filterEl = el)}
            placeholder="Filter connections..."
            kbd="/"
            value={filter()}
            onInput={setFilter}
            onSubmit={() => {
              const first = filtered()[0];
              if (first) select(first);
            }}
            onEscape={() => {
              setFilter("");
              filterEl?.blur();
            }}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <IconButton
            icon="refresh"
            label="Reload connection config"
            onClick={() => void conns.loadConfig()}
            disabled={conns.state.configLoading}
          />
          <Button variant="secondary" size="sm" onClick={newConnection}>
            New <Kbd keys="n" size="sm" />
          </Button>
        </div>

        <div class="cm-list-scroll">
          <div class="cm-group">
            <SectionHeader title="Connections" meta={`${filtered().length} saved`} />
            <Show
              when={filtered().length > 0}
              fallback={<p class="cm-list-empty">No connections match.</p>}
            >
              <ul class="cm-list" role="listbox" aria-label="Saved PostgreSQL connections">
                <For each={filtered()}>
                  {(conn) => (
                    <li>
                      <button
                        type="button"
                        role="option"
                        aria-selected={conn.config.id === activeId()}
                        class={
                          conn.config.id === activeId()
                            ? "cm-item cm-item-selected"
                            : "cm-item"
                        }
                        onClick={() => select(conn)}
                        onDblClick={() => {
                          select(conn);
                          connect();
                        }}
                      >
                        <span class="cm-item-main">
                          <StatusDot active={conn.status === "connected"} />
                          <span class="cm-item-text">
                            <span class="cm-item-name mono">{conn.config.name}</span>
                            <span class="cm-item-sub mono">{conn.config.host}</span>
                          </span>
                        </span>
                        <span class="cm-item-version mono">{conn.config.port}</span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </div>
        </div>
      </aside>

      {/* Right pane: connection configuration */}
      <main class="cm-detail">
        <div class="cm-detail-inner">
          <div class="cm-detail-header">
            <div class="cm-detail-heading">
              <div class="cm-detail-title-row">
                <StatusDot active={active()?.status === "connected"} size="md" />
                <h1 class="cm-detail-title">{draft.name || "New connection"}</h1>
              </div>
              <p class="cm-detail-subtitle mono">
                {getDialect(draft.engine).id.toUpperCase()} • {draft.host} • SSL {draft.sslMode}
              </p>
            </div>
            <div class="cm-detail-badges">
                <span class="cm-readonly mono" title={conns.state.configPath}>db.yml</span>
              <Show when={draft.readOnly}>
                <span class="cm-readonly mono">Read-only</span>
              </Show>
            </div>
          </div>

          <Input label="Connection URI" mono value={uri()} readOnly spellcheck={false} />

          <div class="cm-grid">
            <Input
              label="Connection name"
              mono
              ref={(el) => (nameEl = el)}
              value={draft.name}
              onInput={field("name")}
              spellcheck={false}
            />
            <Select
              label="Database engine"
              mono
              value={draft.engine}
              options={[
                { value: "postgres", label: "PostgreSQL" },
                { value: "mysql", label: "MySQL (driver planned)" },
                { value: "sqlite", label: "SQLite (driver planned)" },
              ]}
              onChange={(value) => changeEngine(value as ConnectionConfig["engine"])}
            />
            <Input
              label="Host"
              mono
              value={draft.host}
              onInput={field("host")}
              spellcheck={false}
            />
            <div class="cm-grid-pair">
              <Input
                ref={portEl}
                label="Port"
                mono
                class="tabular"
                type="number"
                min={1}
                max={65535}
                step={1}
                value={String(draft.port)}
                onInput={field("port")}
                spellcheck={false}
              />
              <Select
                label="SSL mode"
                mono
                value={draft.sslMode}
                options={["disable", "allow", "prefer", "require", "verify-full"].map(
                  (value) => ({ value, label: value }),
                )}
                onChange={(value) => setDraft("sslMode", value as Draft["sslMode"])}
              />
            </div>
            <Input
              label="Database"
              mono
              value={draft.database}
              onInput={field("database")}
              spellcheck={false}
            />
            <Input
              label="Username"
              mono
              value={draft.username}
              onInput={field("username")}
              spellcheck={false}
            />
            <Input
              label="Password"
              mono
              type="password"
              value={draft.password}
              onInput={field("password")}
            />
          </div>

          <div class="cm-actions">
            <div class="cm-actions-left">
              <Button variant="primary" onClick={connect} loading={active()?.status === "connecting"}>
                Connect <Kbd keys="enter" size="sm" variant="inverted" />
              </Button>
              <Button variant="secondary" onClick={test} loading={testing()}>
                Test connection <Kbd keys="t" size="sm" />
              </Button>
            </div>
            <span class="cm-ping mono tabular">{ping() ?? "Last ping: —"}</span>
          </div>

          <Show when={active()?.error}>
            <p class="cm-error mono">{active()?.error}</p>
          </Show>
          <Show when={conns.state.configError}>
            <p class="cm-error mono" role="alert">{conns.state.configError}</p>
          </Show>
        </div>
      </main>
    </div>
  );
}
