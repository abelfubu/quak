class Quak < Formula
  desc "Command-line launcher for the Quak macOS apps"
  homepage "https://github.com/abelfubu/quak"
  url "https://github.com/abelfubu/quak/releases/download/v0.1.0-beta.1/quak"
  version "0.1.0-beta.1"
  sha256 "dbbff0133acea9ab76f139c2abc75a8a18506a32442bc768028b5b91dbd898b7"
  license "MIT"

  depends_on :macos
  depends_on "node"

  resource "quakdb" do
    url "https://github.com/abelfubu/quak/releases/download/v0.1.0-beta.1/quakdb"
    sha256 "2712d456ba3951a64e0df841c2338909f873807d6aacea8e44821d2c69dcd04f"
  end

  def install
    bin.install "quak"
    resource("quakdb").stage { bin.install "quakdb" }
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/quak version")
    assert_match "Query quak-db connections", shell_output("#{bin}/quakdb --help")
  end
end
