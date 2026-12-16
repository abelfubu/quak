cask "quak-gh" do
  version "0.1.0-beta.4"
  sha256 "0000000000000000000000000000000000000000000000000000000000000000"

  url "https://github.com/abelfubu/quak/releases/download/v#{version}/quak-gh_#{version}_aarch64.dmg"
  name "Quak GH"
  desc "Keyboard-first GitHub inbox"
  homepage "https://github.com/abelfubu/quak"

  depends_on arch: :arm64
  depends_on macos: :monterey

  app "Quak GH.app"

  postflight_steps do
    run "/usr/bin/xattr", args: ["-dr", "com.apple.quarantine", "{{appdir}}/Quak GH.app"], must_succeed: false
  end
end
