import { describe, expect, it } from "vitest";
import { betaChannelVersion, compareVersions, fetchLatestRelease, setUpdatesEnabled, updateAvailable, updatesEnabled } from "./updates";
import { QUAK_RELEASE_VERSION } from "./release-version";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe("release updates", () => {
  it("orders stable and beta versions", () => {
    expect(compareVersions("0.1.0-beta.5", "0.1.0-beta.4")).toBeGreaterThan(0);
    expect(compareVersions("0.1.0", "0.1.0-beta.5")).toBeGreaterThan(0);
    expect(compareVersions("0.2.0-beta.1", "0.1.0")).toBeGreaterThan(0);
    expect(updateAvailable("0.1.0-beta.4", "0.1.0-beta.5")).toBe(true);
    expect(updateAvailable("0.1.0-beta.5", "0.1.0-beta.5")).toBe(false);
    expect(betaChannelVersion("0.1.0")).toBe(QUAK_RELEASE_VERSION);
  });

  it("uses the newest non-draft release, including prereleases", async () => {
    const release = await fetchLatestRelease(async () => new Response(JSON.stringify([
      { tag_name: "v0.1.0-beta.6", draft: true },
      { tag_name: "v0.1.0-beta.5", html_url: "https://example.test/release", body: "Fixed installs", prerelease: true },
    ]), { status: 200 }));
    expect(release.version).toBe("0.1.0-beta.5");
    expect(release.notes).toBe("Fixed installs");
    expect(release.prerelease).toBe(true);
  });

  it("persists the automatic-check preference", () => {
    const storage = new MemoryStorage() as unknown as Storage;
    expect(updatesEnabled(storage)).toBe(true);
    setUpdatesEnabled(false, storage);
    expect(updatesEnabled(storage)).toBe(false);
    setUpdatesEnabled(true, storage);
    expect(updatesEnabled(storage)).toBe(true);
  });

  it("reports GitHub failures", async () => {
    await expect(fetchLatestRelease(async () => new Response("no", { status: 503 }))).rejects.toThrow("503");
  });
});
