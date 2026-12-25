import * as v from "valibot";
import { shownVersion } from "./fields.ts";

export const reviewerIndependenceSchema = v.object({
  expectedVersion: shownVersion,
  reviewerIndependence: v.optional(v.boolean(), false),
});
