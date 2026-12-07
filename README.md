# quak-db

Keyboard-first PostgreSQL client built with Tauri, SolidJS, and Monaco with Vim keybindings.

## Connection configuration

Create `$HOME/.config/quak-db/config.yml`:

```bash
mkdir -p "$HOME/.config/quak-db"
cp config.example.yml "$HOME/.config/quak-db/config.yml"
chmod 600 "$HOME/.config/quak-db/config.yml"
```

Example:

```yaml
connections:
  - id: local
    name: Local PostgreSQL
    host: localhost
    port: 5432
    database: postgres
    username: postgres
    password: ${POSTGRES_PASSWORD}
    ssl_mode: disable
    read_only: false
    env_tag: local
```

Required keys: `id`, `name`, `host`, `database`, `username`.

Optional keys: `port` (5432), `password`, `ssl_mode` (prefer), `read_only` (false), and `env_tag`. SSL modes: `disable`, `allow`, `prefer`, `require`, `verify-full`.

Use `${ENV_VAR}` in any string field to read environment variables. Missing variables and invalid YAML produce a visible configuration error. Prefer environment variables or another secret store over plaintext passwords.

File-managed connections load at startup. Use **Reload connection config** in the connection manager after editing the file. Connections created through the UI currently last for the application session only.

## Development

```bash
npm install
npm run tauri dev
```

Checks:

```bash
npm test
npm run test:e2e
cd src-tauri && cargo test
```
