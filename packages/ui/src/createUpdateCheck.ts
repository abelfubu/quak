import { createSignal } from "solid-js";
import { fetchLatestRelease, updateAvailable, updatesEnabled, type QuakRelease } from "./updates";

export function createUpdateCheck(currentVersion: () => string) {
  const [checking, setChecking] = createSignal(false);
  const [release, setRelease] = createSignal<QuakRelease>();
  const [error, setError] = createSignal("");
  const [upToDate, setUpToDate] = createSignal(false);

  async function check() {
    if (!currentVersion() || checking()) return;
    setChecking(true);
    setError("");
    setUpToDate(false);
    try {
      const latest = await fetchLatestRelease();
      if (updateAvailable(currentVersion(), latest.version)) setRelease(latest);
      else {
        setRelease(undefined);
        setUpToDate(true);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setChecking(false);
    }
  }

  return { check, checking, release, error, upToDate, enabled: updatesEnabled };
}
