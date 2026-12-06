import { createToaster } from "../components/ui";

/** App-wide toaster singleton. ToastHost is mounted once in AppShell. */
export const toast = createToaster();
