import { createSignal, onMount, Show } from "solid-js";
import { Button } from "./Button";
import { Switch } from "./Switch";
import { createUpdateCheck } from "./createUpdateCheck";
import { quakBuildInfo } from "./build-info";
import { setUpdatesEnabled, updatesEnabled, openExternal, type QuakRelease } from "./updates";
import "./UpdateCenter.css";

export const HOMEBREW_UPDATE_COMMAND = "brew update && brew upgrade --cask quak-db quak-gh quak-review && brew upgrade abelfubu/tap/quak";

function ReleaseDetails(props: { release: QuakRelease }) {
  const [copied, setCopied] = createSignal(false);
  async function copyCommand() {
    await navigator.clipboard.writeText(HOMEBREW_UPDATE_COMMAND);
    setCopied(true);
  }
  return (
    <div class="quak-update-details">
      <strong>Update available: {props.release.version}</strong>
      <div class="quak-update-actions">
        <a class="btn btn-primary btn-sm" href={props.release.url} target="_blank" rel="noreferrer" onClick={(event) => { event.preventDefault(); void openExternal(props.release.url); }}>Download update</a>
        <Button size="sm" variant="secondary" onClick={copyCommand}>{copied() ? "Copied" : "Copy Homebrew command"}</Button>
      </div>
      <Show when={props.release.notes}>
        <details class="quak-update-notes"><summary>Release notes</summary><pre>{props.release.notes}</pre></details>
      </Show>
    </div>
  );
}

export function UpdateSettings(props: { currentVersion: string }) {
  const update = createUpdateCheck(() => props.currentVersion);
  const [enabled, setEnabled] = createSignal(updatesEnabled());
  const build = quakBuildInfo();
  function changeEnabled(value: boolean) {
    setEnabled(value);
    setUpdatesEnabled(value);
  }
  return (
    <section class="quak-update-settings" aria-label="Application updates">
      <div class="quak-update-heading"><strong>Updates</strong><span>Current version {props.currentVersion}</span></div>
      <small class="quak-build-info" data-testid="quak-build-info">Build {build.commit}{build.development ? " · development" : " · production"}</small>
      <Switch checked={enabled()} onChange={changeEnabled} label="Check for updates automatically" hint="Check GitHub releases when the app starts" />
      <Button size="sm" variant="secondary" disabled={update.checking()} onClick={update.check}>{update.checking() ? "Checking…" : "Check now"}</Button>
      <Show when={update.upToDate()}><span class="quak-update-success">You are up to date.</span></Show>
      <Show when={update.error()}><span class="quak-update-error" role="alert">{update.error()}</span></Show>
      <Show when={update.release()}>{(release) => <ReleaseDetails release={release()} />}</Show>
    </section>
  );
}

export function UpdateNotice(props: { currentVersion: string; native?: boolean }) {
  const update = createUpdateCheck(() => props.currentVersion);
  const [dismissed, setDismissed] = createSignal(false);
  onMount(() => {
    const isNative = props.native ?? ("__TAURI_INTERNALS__" in window);
    if (isNative && updatesEnabled()) void update.check();
  });
  return (
    <Show when={!dismissed() && update.release()}>
      {(release) => <aside class="quak-update-notice" role="status"><button class="quak-update-dismiss" aria-label="Dismiss update notification" onClick={() => setDismissed(true)}>×</button><ReleaseDetails release={release()} /></aside>}
    </Show>
  );
}
