import { minLength, object, pipe, regex, string } from "valibot";

export const addProjectSchema = object({
  connection: pipe(string(), minLength(1, "Choose a connection.")),
  repository: pipe(string(), regex(/^[^/]+\/[^/]+$/, "Choose a repository from the results.")),
  model: pipe(string(), minLength(1, "Choose an orchestrator model.")),
});
