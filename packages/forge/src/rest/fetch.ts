export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
