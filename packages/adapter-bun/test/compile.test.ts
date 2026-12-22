import { afterEach, expect, test } from 'bun:test';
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
		root,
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

test('finds the handoff file while another build is running', async () => {
	const root = mkdtempSync(join(tmpdir(), 'adapter-bun-compile-'));
	temps.push(root);
	const builder = fakeBuilder(root);
	const server = builder.getServerDirectory();
	const out = join(root, 'build');
	writeFileSync(join(root, 'output/seed.js'), '');
	writeFileSync(join(server, 'warm.js'), "import '../seed.js';\n");
	mkdirSync(join(root, 'busy'));
	const modules = Array.from({ length: 300 }, (_, index) => `m${index}`);
	for (const name of modules) {
		writeFileSync(join(root, 'busy', `${name}.js`), `export const ${name} = 0;\n`);
	}
	writeFileSync(
		join(root, 'busy/index.js'),
		modules.map((name) => `export * from './${name}.js';\n`).join('')
	);

	// `warm` has read the directory of the handoff file; `busy` keeps the bundler occupied (#225).
	// Bun 1.4.5 then reuses that listing for the in-process build and cannot resolve the file
	const warm = Bun.build({ entrypoints: [join(server, 'warm.js')] });
	const busy = Bun.build({ entrypoints: [join(root, 'busy/index.js')] });
	await warm;
	await adapter({ out, buildOptions: { compile: true } }).adapt(builder as never);
	expect(existsSync(join(out, 'server'))).toBe(true);
	await busy;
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
