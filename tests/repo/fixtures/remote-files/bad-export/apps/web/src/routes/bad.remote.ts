import { query } from "$app/server";
import { helper } from "./helper.ts";
export const limit = 5;
export function plain() {}
export const ok = query(async () => helper);
export { helper } from "./helper.ts";
