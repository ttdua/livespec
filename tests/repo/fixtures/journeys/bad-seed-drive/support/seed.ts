declare function callFixture(browser: unknown, fn: string, arg?: object): Promise<void>;
export const drive = () => callFixture(undefined, "driveRequest", {});
