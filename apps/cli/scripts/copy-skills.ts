import { cpSync } from "node:fs";
import { fileURLToPath } from "node:url";

cpSync(
  fileURLToPath(new URL("../../../skills", import.meta.url)),
  fileURLToPath(new URL("../dist/skills", import.meta.url)),
  { recursive: true },
);
