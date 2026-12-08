import { afterEach, expect, mock, test } from 'bun:test';

interface Env {
	number_env: (name: string, fallback: number, limits?: { min?: number }) => number;
}

const saved = { ...process.env };

afterEach(() => {
	for (const name of Object.keys(process.env)) delete process.env[name];
	Object.assign(process.env, saved);
});

async function loadEnv(): Promise<Env> {
	mock.module('#@sveltejs/adapter-bun', () => ({
		env_prefix: 'LIVESPEC_',
		origin: undefined,
		server: {},
		app_dir: '_app',
		base: '',
		dir: '.',
		embed: false,
		assets: [],
		redirects: [],
		server_assets: []
	}));
	// a variable specifier keeps tsc from resolving the untyped vendored module
	const specifier = '../src/env.js';
	return (await import(specifier)) as Env;
}

test('unknown prefixed variables do not abort', async () => {
	process.env.LIVESPEC_UNKNOWN_SETTING = '1';
	await expect(loadEnv()).resolves.toBeDefined();
});

test('known variables are still validated', async () => {
	process.env.LIVESPEC_XFF_DEPTH = '0';
	const { number_env } = await loadEnv();
	expect(() => number_env('XFF_DEPTH', 1, { min: 1 })).toThrow(/LIVESPEC_XFF_DEPTH/);
});
