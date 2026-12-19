import { execFileSync } from "node:child_process";

function sourceCommit(): string {
  if (process.env.QUAK_COMMIT) return process.env.QUAK_COMMIT;
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

export function quakViteBuildInfo(mode: string): Record<string, string> {
  return {
    "__QUAK_COMMIT__": JSON.stringify(sourceCommit()),
    "__QUAK_DEV__": JSON.stringify(mode === "development"),
  };
}
