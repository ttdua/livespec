import { afterEach, expect, mock, test } from 'bun:test';
import * as v from 'valibot';

const envModule = v.object({
	number_env: v.pipe(
		v.function(),
		v.args(v.tuple([v.string(), v.number(), v.object({ min: v.optional(v.number()) })])),
		v.returns(v.number())
	)
});
type Env = v.InferOutput<typeof envModule>;

const saved = { ...process.env };

afterEach(() => {
	for (const name of Object.keys(process.env)) Reflect.deleteProperty(process.env, name);
	Object.assign(process.env, saved);
});

async function loadEnv(): Promise<Env> {
	await mock.module('#@sveltejs/adapter-bun', () => ({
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
	return v.parse(envModule, await import(specifier));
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
