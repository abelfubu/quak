declare const __QUAK_COMMIT__: string | undefined;
declare const __QUAK_DEV__: boolean | undefined;

export interface QuakBuildInfo {
  commit: string;
  development: boolean;
}

/** Build metadata injected by each app's Vite config. Safe in unit tests and browsers. */
export function quakBuildInfo(): QuakBuildInfo {
  const globals = globalThis as { __QUAK_COMMIT__?: string; __QUAK_DEV__?: boolean };
  const commit = typeof __QUAK_COMMIT__ === "string" ? __QUAK_COMMIT__ : globals.__QUAK_COMMIT__;
  const development = typeof __QUAK_DEV__ === "boolean" ? __QUAK_DEV__ : globals.__QUAK_DEV__;
  return { commit: commit || "unknown", development: development === true };
}
