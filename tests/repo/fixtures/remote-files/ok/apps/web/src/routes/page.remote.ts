import { query } from "$app/server";
export const hello = query(async () => "hi");

export type Shape = { a: 1 };
export interface Other { b: 2 }

