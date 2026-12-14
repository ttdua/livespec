import { minLength, object, pipe, string } from "valibot";

export const connectSchema = object({
  account: pipe(string(), minLength(1, "Choose an account to connect.")),
});
