cask "quak-gh" do
  version "0.1.0-beta.2"
  sha256 "1323e8a184818dee22e9b75a6a635789ad25a6250ce2e07e784f52983df2c2c9"

  url "https://github.com/abelfubu/quak/releases/download/v#{version}/quak-gh_#{version}_aarch64.dmg"
  name "Quak GH"
  desc "Keyboard-first GitHub inbox"
  homepage "https://github.com/abelfubu/quak"

  depends_on arch: :arm64
  depends_on macos: :monterey

  app "Quak GH.app"
end
