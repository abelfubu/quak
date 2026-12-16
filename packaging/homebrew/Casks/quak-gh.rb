cask "quak-gh" do
  version "0.1.0-beta.1"
  sha256 "307b66dcbae2a620a0cdc3048bcdf6211f97524a8feea44b943f3b08c23abc5d"

  url "https://github.com/abelfubu/quak/releases/download/v#{version}/quak-gh_#{version}_aarch64.dmg"
  name "Quak GH"
  desc "Keyboard-first GitHub inbox"
  homepage "https://github.com/abelfubu/quak"

  depends_on arch: :arm64
  depends_on macos: :monterey

  app "Quak GH.app"
end
