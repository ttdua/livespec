import { minLength, pipe, string } from "valibot";

export const accountRefSchema = pipe(string(), minLength(1));
