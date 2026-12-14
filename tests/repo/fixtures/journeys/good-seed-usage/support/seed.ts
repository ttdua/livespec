declare function callFixture(browser: unknown, fn: string): Promise<void>;
export const seed = () => callFixture(undefined, "seedUsage");
