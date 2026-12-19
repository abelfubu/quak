class Quak < Formula
  desc "Command-line launcher for the Quak macOS apps"
  homepage "https://github.com/abelfubu/quak"
  url "https://github.com/abelfubu/quak/releases/download/v0.1.0-beta.6/quak-cli-0.1.0-beta.6.tar.gz"
  sha256 "b724e5805aea88af08e350cf1cb04bf0113fa65cb58990fcb56e991624ae5523"
  license "MIT"

  depends_on :macos
  depends_on "node"

  resource "quakdb" do
    url "https://github.com/abelfubu/quak/releases/download/v0.1.0-beta.6/quakdb"
    sha256 "da52b54ad6269434e8286651e742018ff012c7a0a67848ffd8de14641fad5c31"
  end

  def install
    libexec.install Dir["*"]
    (bin/"quak").write <<~EOS
      #!/bin/sh
      exec "#{formula_opt_bin("node")}/node" "#{libexec}/main.js" "$@"
    EOS
    chmod 0755, bin/"quak"
    resource("quakdb").stage { bin.install "quakdb" }
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/quak version")
    assert_match "Query quak-db connections", shell_output("#{bin}/quakdb --help")
  end
end
