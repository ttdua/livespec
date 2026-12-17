import type { ReviewRepositoryFactory } from "../server/ports.ts";
import { sqliteReviewRepository } from "./review-repository.ts";

export { reviewsMigrations } from "./migrations.ts";
export type { ReviewsTables } from "./schema.ts";

export const sqliteReviewRepositories: ReviewRepositoryFactory = (db) => sqliteReviewRepository(db);
