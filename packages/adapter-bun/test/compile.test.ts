import { afterEach, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import adapter from '../index.js';

const temps: string[] = [];

afterEach(() => {
	for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The parts of SvelteKit's `Builder` that `adapt` touches, for an app with no assets. */
function fakeBuilder(root: string) {
	const server = join(root, 'output/server');
	mkdirSync(server, { recursive: true });
	writeFileSync(join(server, 'server.js'), 'export const server = {};\n');
	writeFileSync(
		join(server, 'adapter-index.js'),
		"import { base } from '../adapter-bun.js';\nconsole.log(base);\n"
	);
	const quiet = (_message: string) => {};
	return {
		config: { appDir: '_app', paths: { base: '', origin: undefined } },
		log: { minor: quiet, warn: quiet, error: quiet, info: quiet },
		prerendered: { pages: new Map(), redirects: new Map() },
		routes: [],
		getServerDirectory: () => server,
		getBuildDirectory: (name: string) => join(root, name),
		generateServerInstance: quiet,
		hasServerInstrumentationFile: () => false,
		writeClient: () => [],
		writePrerendered: () => [],
		findServerAssets: () => []
	};
}

test('compile bundles in a fresh process, away from this process resolver cache', async () => {
	const root = mkdtempSync(join(tmpdir(), 'adapter-bun-compile-'));
	temps.push(root);
	const builder = fakeBuilder(root);
	const out = join(root, 'build');
	// Bun 1.4.5 can reuse a directory listing cached before the handoff file was written (#225)
	const build = spyOn(Bun, 'build');
	try {
		await adapter({ out, buildOptions: { compile: true } }).adapt(builder as never);
		expect(build).not.toHaveBeenCalled();
	} finally {
		build.mockRestore();
	}
	expect(existsSync(join(out, 'server'))).toBe(true);
}, 60_000);

test('compile failures surface the bundler messages', async () => {
	const root = mkdtempSync(join(tmpdir(), 'adapter-bun-compile-'));
	temps.push(root);
	const builder = fakeBuilder(root);
	writeFileSync(join(root, 'output/server/adapter-index.js'), "import './missing.js';\n");
	const errors: string[] = [];
	builder.log.error = (message: string) => void errors.push(message);

	const adapt = adapter({ out: join(root, 'build'), buildOptions: { compile: true } }).adapt;
	await expect(adapt(builder as never)).rejects.toBeInstanceOf(AggregateError);
	expect(errors.join('\n')).toContain('Could not resolve: "./missing.js"');
}, 60_000);
