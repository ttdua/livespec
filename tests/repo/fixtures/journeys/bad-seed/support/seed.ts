declare function callFixture(browser: unknown, fn: string): Promise<void>;
export const bump = () => callFixture(undefined, "bumpFixture");
