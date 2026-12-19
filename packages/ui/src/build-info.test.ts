import { describe, expect, it, afterEach } from "vitest";
import { quakBuildInfo } from "./build-info";

const globals = globalThis as { __QUAK_COMMIT__?: string; __QUAK_DEV__?: boolean };
const originalCommit = globals.__QUAK_COMMIT__;
const originalDevelopment = globals.__QUAK_DEV__;

afterEach(() => {
  if (originalCommit === undefined) delete globals.__QUAK_COMMIT__;
  else globals.__QUAK_COMMIT__ = originalCommit;
  if (originalDevelopment === undefined) delete globals.__QUAK_DEV__;
  else globals.__QUAK_DEV__ = originalDevelopment;
});

describe("quakBuildInfo", () => {
  it("falls back safely when metadata is absent", () => {
    delete globals.__QUAK_COMMIT__;
    delete globals.__QUAK_DEV__;
    expect(quakBuildInfo()).toEqual({ commit: "unknown", development: false });
  });

  it("reads the commit and development marker injected by Vite", () => {
    globals.__QUAK_COMMIT__ = "abc1234";
    globals.__QUAK_DEV__ = true;
    expect(quakBuildInfo()).toEqual({ commit: "abc1234", development: true });
  });
});
