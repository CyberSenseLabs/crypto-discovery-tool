import { readFileSync } from "node:fs";
import path from "node:path";
import { parseRules, type Rules } from "@/lib/rules/engine";

let cached: Rules | undefined;

/** The bundled rules file, read once per function instance. Server only. */
export function defaultRules(): Rules {
  cached ??= parseRules(
    readFileSync(path.join(process.cwd(), "lib", "rules", "default.yaml"), "utf8"),
  );
  return cached;
}
