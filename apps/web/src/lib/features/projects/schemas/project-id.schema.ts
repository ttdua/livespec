import { minLength, pipe, string } from "valibot";

export const projectIdSchema = pipe(string(), minLength(1));
