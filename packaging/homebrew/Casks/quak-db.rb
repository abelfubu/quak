cask "quak-db" do
  version "0.1.0-beta.2"
  sha256 "ae04f4295ce003bd3154144b46fe8216685af7b34dc6768e3b3023b36c27c759"

  url "https://github.com/abelfubu/quak/releases/download/v#{version}/quak-db_#{version}_aarch64.dmg"
  name "Quak DB"
  desc "Keyboard-first PostgreSQL client"
  homepage "https://github.com/abelfubu/quak"

  depends_on arch: :arm64
  depends_on macos: :monterey

  app "Quak DB.app"
end
