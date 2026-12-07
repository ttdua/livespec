import { query } from "$app/server";
import { greeting } from "#lib";

export const getGreeting = query(async () => greeting("livespec"));
