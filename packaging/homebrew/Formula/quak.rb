class Quak < Formula
  desc "Command-line launcher for the Quak macOS apps"
  homepage "https://github.com/abelfubu/quak"
  url "https://github.com/abelfubu/quak/releases/download/v0.1.0-beta.6/quak-cli-0.1.0-beta.6.tar.gz"
  version "0.1.0-beta.6"
  sha256 "0000000000000000000000000000000000000000000000000000000000000000"
  license "MIT"

  depends_on :macos
  depends_on "node"

  resource "quakdb" do
    url "https://github.com/abelfubu/quak/releases/download/v0.1.0-beta.6/quakdb"
    sha256 "0000000000000000000000000000000000000000000000000000000000000000"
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
