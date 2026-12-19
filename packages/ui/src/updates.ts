import { QUAK_RELEASE_VERSION } from "./release-version";

export type QuakRelease = {
  version: string;
  tag: string;
  url: string;
  notes: string;
  prerelease: boolean;
};

export const UPDATE_PREFERENCE_KEY = "quak.updates.enabled";
export const UPDATE_REPOSITORY = "abelfubu/quak";

export function updatesEnabled(storage: Storage | undefined = globalThis.localStorage): boolean {
  return storage?.getItem(UPDATE_PREFERENCE_KEY) !== "false";
}

export function setUpdatesEnabled(enabled: boolean, storage: Storage | undefined = globalThis.localStorage): void {
  storage?.setItem(UPDATE_PREFERENCE_KEY, String(enabled));
}

function versionParts(version: string): { numbers: number[]; prerelease: string[] } {
  const [core, prerelease = ""] = version.replace(/^v/, "").split("-", 2);
  return { numbers: core.split(".").map((part) => Number.parseInt(part, 10) || 0), prerelease: prerelease.split(".").filter(Boolean) };
}

export function compareVersions(left: string, right: string): number {
  const a = versionParts(left);
  const b = versionParts(right);
  for (let index = 0; index < Math.max(a.numbers.length, b.numbers.length); index += 1) {
    const difference = (a.numbers[index] ?? 0) - (b.numbers[index] ?? 0);
    if (difference) return difference < 0 ? -1 : 1;
  }
  if (!a.prerelease.length && b.prerelease.length) return 1;
  if (a.prerelease.length && !b.prerelease.length) return -1;
  for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index += 1) {
    const x = a.prerelease[index];
    const y = b.prerelease[index];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const numericX = Number(x);
    const numericY = Number(y);
    if (Number.isFinite(numericX) && Number.isFinite(numericY)) return numericX < numericY ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

export function updateAvailable(current: string, candidate: string): boolean {
  return compareVersions(candidate, current) > 0;
}

export function betaChannelVersion(version: string): string {
  if (version === "0.1.0") return QUAK_RELEASE_VERSION;
  return version.includes("-") ? version : `${version}-beta.0`;
}

export async function openExternal(url: string): Promise<void> {
  if ("__TAURI_INTERNALS__" in window) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("plugin:opener|open_url", { url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

type GithubRelease = { tag_name?: string; html_url?: string; body?: string; prerelease?: boolean; draft?: boolean };

export async function fetchLatestRelease(fetcher: typeof fetch = fetch): Promise<QuakRelease> {
  const response = await fetcher(`https://api.github.com/repos/${UPDATE_REPOSITORY}/releases?per_page=20`, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`GitHub releases returned ${response.status}`);
  const releases = await response.json() as GithubRelease[];
  const release = releases.find((item) => !item.draft && item.tag_name);
  if (!release?.tag_name) throw new Error("No published quak release was found");
  return {
    version: release.tag_name.replace(/^v/, ""),
    tag: release.tag_name,
    url: release.html_url ?? `https://github.com/${UPDATE_REPOSITORY}/releases/tag/${release.tag_name}`,
    notes: release.body ?? "",
    prerelease: Boolean(release.prerelease),
  };
}
