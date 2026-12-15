class Quak < Formula
  desc "Command-line launcher for the Quak macOS apps"
  homepage "https://github.com/abelfubu/quak"
  url "https://github.com/abelfubu/quak/releases/download/v0.1.0-beta.1/quak"
  version "0.1.0-beta.1"
  sha256 "a11decbe7d4ed7177572a0914d658b04752d93d0b693fbb1bbd8fd9efc92e855"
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
