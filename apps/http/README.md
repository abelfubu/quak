# Quak HTTP

Keyboard-first local HTTP workspace built with Solid, Monaco, and Tauri.

## Run

```bash
pnpm --filter @quak/http dev
```

For the native app:

```bash
pnpm --dir apps/http exec tauri dev
```

## First vertical slice

- Open a local project and browse `.http` files in a shared keyboard-accessible file tree.
- Create files and folders.
- Edit requests with Monaco, HTTP tokens, and optional Vim mode.
- Send requests with `Cmd/Ctrl+Enter`.
- Move between request tabs with `Shift+H` / `Shift+L`; move between sidebar, editor, and response panes with `Ctrl+H` / `Ctrl+L`.
- Inspect status, headers, timing, and highlighted JSON responses.
- Use the shared command palette, appearance settings, and keybindings sheet.

## Example project

Open `apps/http/example` in the native app. The example URLs are placeholders. Browser development mode uses a demo project and `fetch` so the UI can be tested without Tauri.

## Environments

Create one JSON file per environment under `environments/` in the project root, or use a single `environments.json` map:

```json
// environments.json
{
  "local": { "host": "http://localhost:3000", "token": "local-token" },
  "production": { "host": "https://api.example.com", "token": "production-token" }
}
```

For separate files:

```json
// environments/local.json
{
  "host": "http://localhost:3000",
  "token": "local-token"
}
```

The environment selector lists these files. Values replace `{{host}}`, `{{token}}`, and other variables in request URLs, headers, and bodies. Unknown variables remain visible instead of being silently removed. Create or edit `.env` and environment JSON files in the project; saving them refreshes the active variable map.

## Settings and appearance

Press `Cmd+,` to open Settings. Native builds load and save the shared `~/.config/quak/global.yml` appearance through the same `load_appearance_settings` and `save_appearance_settings` commands as Quak DB, GH, and Review. Browser development keeps a local fallback.

## Request history

The response header and command palette include **Request history**. The latest 20 responses are stored per project in local application storage. Select an entry to restore its status, headers, timing, and read-only body without resending the request.

## HTTP IntelliSense

The request editor includes Monaco language providers for HTTP methods, common headers, environment-variable completion, hover documentation, and diagnostics. Unknown `{{variables}}` are marked as warnings. This is built-in IntelliSense, not an external LSP server.

## REST Client compatibility

Multiple requests can share one file with `###` separators. Quak HTTP executes only the request under the editor cursor:

```http
GET {{host}}/health

### Create user
POST {{host}}/users
Content-Type: application/json

{"name":"Ada"}

### Delete user
DELETE {{host}}/users/1
```

The parser supports common [humao REST Client](https://marketplace.visualstudio.com/items?itemName=humao.rest-client) variable features:

- Named variables: `// @name token = local-token` or `# @name token = local-token`.
- Project `.env` values and `{{$dotenv TOKEN}}` references.
- A shared `variables` object in `environments.json`, with per-environment overrides.

Unsupported features include authentication helpers, response saving, and the full httpyak compatibility layer.

## Native scopes

The default Tauri capability grants filesystem access only under `$HOME` and `/tmp`, and HTTP access to `http://**` and `https://**`. These scopes are intentionally broad for the first developer-tool slice. Restrict them before distributing to users who open untrusted projects.

## Checks

```bash
pnpm --filter @quak/http typecheck
pnpm --filter @quak/http test
pnpm --filter @quak/http build
pnpm --filter @quak/http test:e2e
```

Request authentication helpers, response saving, and the full httpyak compatibility layer are not implemented yet.
