cask "quak-review" do
  version "0.1.0-beta.1"
  sha256 "0000000000000000000000000000000000000000000000000000000000000000"

  url "https://github.com/abelfubu/quak/releases/download/v#{version}/quak-review_#{version}_aarch64.dmg"
  name "quak review"
  desc "Keyboard-first GitHub and agent review"
  homepage "https://github.com/abelfubu/quak"

  auto_updates true
  depends_on arch: :arm64
  depends_on macos: :monterey

  app "quak review.app"
end
