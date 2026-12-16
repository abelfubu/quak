cask "quak-review" do
  version "0.1.0-beta.2"
  sha256 "a628992b3231835e9b41abe96914ba71a6b2c97fe6a25d0ec758221796890ca1"

  url "https://github.com/abelfubu/quak/releases/download/v#{version}/quak-review_#{version}_aarch64.dmg"
  name "Quak Review"
  desc "Keyboard-first GitHub and agent review"
  homepage "https://github.com/abelfubu/quak"

  depends_on arch: :arm64
  depends_on macos: :monterey

  app "Quak Review.app"
end
