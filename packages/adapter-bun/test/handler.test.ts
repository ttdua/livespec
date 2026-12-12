import { afterEach, expect, mock, test } from 'bun:test';
import * as v from 'valibot';

const handlerModule = v.object({
	handler: v.pipe(
		v.function(),
		v.args(v.tuple([v.instance(Request), v.unknown()])),
		v.returnsAsync(v.instance(Response))
	),
	set_origin: v.pipe(v.function(), v.args(v.tuple([v.string()])), v.returns(v.void()))
});
type HandlerModule = v.InferOutput<typeof handlerModule>;
type Handler = HandlerModule['handler'];

const saved = { ...process.env };
let case_id = 0;

afterEach(() => {
	for (const name of Object.keys(process.env)) Reflect.deleteProperty(process.env, name);
	Object.assign(process.env, saved);
});

/**
 * Loads a fresh copy of handler.js so the module-level origin starts unset.
 * The `?case=` query makes each import re-evaluate the module against the current mock.
 */
async function load(
	options: { origin?: string; env?: Record<string, string> } = {}
): Promise<HandlerModule> {
	await mock.module('#@sveltejs/adapter-bun', () => ({
		env_prefix: 'LIVESPEC_',
		origin: options.origin,
		server: {
			init: async () => {},
			respond: async (request: Request) => new Response(request.url)
		},
		app_dir: '_app',
		base: '',
		dir: '.',
		embed: false,
		assets: [],
		redirects: [],
		server_assets: []
	}));
	for (const [name, value] of Object.entries(options.env ?? {})) {
		process.env[`LIVESPEC_${name}`] = value;
	}
	// a variable specifier keeps tsc from resolving the untyped vendored module
	const specifier = `../src/handler.js?case=${case_id++}`;
	return v.parse(handlerModule, await import(specifier));
}

const server = {
	requestIP: () => null,
	timeout() {}
};

async function body_for(
	handler: Handler,
	url = 'http://127.0.0.1:4317/a?b=1',
	host = '127.0.0.1:4317'
): Promise<string> {
	const response = await handler(new Request(url, { headers: { host } }), server);
	return response.text();
}

test('set origin is used for requests', async () => {
	const { handler, set_origin } = await load();
	set_origin('http://127.0.0.1:4317');
	expect(await body_for(handler, 'http://localhost:9999/a?b=1', 'localhost:9999')).toBe(
		'http://127.0.0.1:4317/a?b=1'
	);
});

test('a later set origin replaces an earlier one', async () => {
	const { handler, set_origin } = await load();
	set_origin('http://127.0.0.1:4317');
	set_origin('http://127.0.0.1:4318');
	expect(await body_for(handler)).toStartWith('http://127.0.0.1:4318/');
});

test('set origin is canonicalized', async () => {
	const { handler, set_origin } = await load();
	set_origin('HTTP://127.0.0.1:4317/x');
	expect(await body_for(handler)).toBe('http://127.0.0.1:4317/a?b=1');
});

test('set origin overrides ORIGIN', async () => {
	const { handler, set_origin } = await load({ env: { ORIGIN: 'https://example.com' } });
	set_origin('http://127.0.0.1:4317');
	expect(await body_for(handler)).toStartWith('http://127.0.0.1:4317/');
});

test('paths.origin stays in effect', async () => {
	const { handler, set_origin } = await load({ origin: 'https://paths.example' });
	expect(() => set_origin('http://127.0.0.1:4317')).not.toThrow();
	expect(await body_for(handler)).toBe('https://paths.example/a?b=1');
	expect(() => set_origin('ftp://x')).toThrow('"ftp://x"');
});

test('invalid origins throw and keep the previous one', async () => {
	const { handler, set_origin } = await load();
	set_origin('http://127.0.0.1:4317');
	expect(() => set_origin('ftp://127.0.0.1')).toThrow('"ftp://127.0.0.1"');
	expect(() => set_origin('not a url')).toThrow('"not a url"');
	expect(await body_for(handler)).toBe('http://127.0.0.1:4317/a?b=1');
});

test('without a set origin the upstream https derivation applies', async () => {
	const { handler } = await load();
	expect(await body_for(handler)).toBe('https://127.0.0.1:4317/a?b=1');
});
