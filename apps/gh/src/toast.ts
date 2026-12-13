import { createToaster } from "@quak/ui";

const toaster = createToaster();
let lastSuccess = "";
let lastSuccessAt = 0;

export const toast = {
  ...toaster,
  success(message: string) {
    const now = Date.now();
    if (message === lastSuccess && now - lastSuccessAt < 500) return;
    lastSuccess = message;
    lastSuccessAt = now;
    toaster.success(message);
  },
};
