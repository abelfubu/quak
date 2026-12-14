class Quak < Formula
  desc "Command-line launcher for the Quak macOS apps"
  homepage "https://github.com/abelfubu/quak"
  url "https://github.com/abelfubu/quak/releases/download/v#{version}/quak"
  version "0.1.0-beta.1"
  sha256 "0000000000000000000000000000000000000000000000000000000000000000"
  license "MIT"

  depends_on :macos
  depends_on "node"

  def install
    bin.install "quak"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/quak version")
  end
end
