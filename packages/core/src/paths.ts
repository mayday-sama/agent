import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Repository root, whatever the current working directory. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const DATA_DIR = resolve(ROOT, "data");
