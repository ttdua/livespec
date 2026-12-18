declare function callFixture(browser: unknown, fn: string, arg?: object): Promise<void>;
export const seed = () => callFixture(undefined, "seedChat", { messages: [] });
