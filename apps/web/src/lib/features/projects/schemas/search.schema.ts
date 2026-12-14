import { maxLength, minLength, object, pipe, string } from "valibot";

export const searchSchema = object({
  connection: pipe(string(), minLength(1)),
  text: pipe(string(), maxLength(100)),
});
