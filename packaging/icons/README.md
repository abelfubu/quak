# Quak app icons

`quak-db.png`, `quak-gh.png`, and `quak-review.png` are the canonical 1024 px source images. They have transparent rounded corners and are based on the supplied Stitch designs.

Regenerate every native icon set from the repository root:

```bash
pnpm --filter @quak/db exec tauri icon "$PWD/packaging/icons/quak-db.png"
pnpm --filter @quak/gh exec tauri icon "$PWD/packaging/icons/quak-gh.png"
pnpm --filter @quak/review exec tauri icon "$PWD/packaging/icons/quak-review.png"
```

Build each Tauri app after regeneration to embed the new `icon.icns` and platform assets.
