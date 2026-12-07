import { homedir } from "node:os";
import type { ProcessInput } from "./app-config.ts";

/** The only reader of `process.argv` and `process.env`. */
export function readProcessInput(): ProcessInput {
  return {
    argv: process.argv.slice(2),
    env: process.env,
    platform: process.platform,
    home: homedir(),
  };
}
