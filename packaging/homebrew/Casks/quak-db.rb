cask "quak-db" do
  version "0.1.0-beta.6"
  sha256 "15e678086b5ded29045fce35c4dc81d5c2c1c6d01894e92d42d7b6e338edb531"

  url "https://github.com/abelfubu/quak/releases/download/v#{version}/quak-db_#{version}_aarch64.dmg"
  name "Quak DB"
  desc "Keyboard-first PostgreSQL client"
  homepage "https://github.com/abelfubu/quak"

  depends_on arch: :arm64
  depends_on macos: :monterey

  app "Quak DB.app"

  postflight_steps do
    run "/usr/bin/xattr", args: ["-dr", "com.apple.quarantine", "{{appdir}}/Quak DB.app"], must_succeed: false
  end
end
