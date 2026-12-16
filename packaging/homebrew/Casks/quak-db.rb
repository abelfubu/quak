cask "quak-db" do
  version "0.1.0-beta.1"
  sha256 "7ebff8b58f90425ab93bfa9ec911049e2ad3941b5e00ba23edee9c032d278238"

  url "https://github.com/abelfubu/quak/releases/download/v#{version}/quak-db_#{version}_aarch64.dmg"
  name "Quak DB"
  desc "Keyboard-first PostgreSQL client"
  homepage "https://github.com/abelfubu/quak"

  depends_on arch: :arm64
  depends_on macos: :monterey

  app "Quak DB.app"
end
