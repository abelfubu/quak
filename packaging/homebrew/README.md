# Homebrew quak

Unsigned macOS Apple Silicon beta applications and terminal launcher.

```bash
brew tap abelfubu/tap
brew install --cask quak-db quak-gh quak-review
brew install abelfubu/tap/quak
```

The apps are not notarized; macOS can show a Gatekeeper warning. `quak gh` and `quak review` require `gh` and `gh auth login`.

Upgrade with `brew update && brew upgrade`. See the [release guide](../../docs/distribution.md) for checksums, CI, and clean-machine verification.
