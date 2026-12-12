/// <reference types="vite/client" />

interface Window {
  /** Browser tests disable native plugin IPC while retaining the real router. */
  __QUAK_E2E__?: boolean;
}
