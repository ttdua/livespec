import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as v from 'valibot';
import adapter from '../index.js';

const packageDir = new URL('..', import.meta.url).pathname;
const temps: string[] = [];

afterEach(() => {
	for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function postPlugins(options?: Parameters<typeof adapter>[0]): HookPlugin[] {
	const vite = adapter(options).vite;
	if (vite === undefined || typeof vite === 'function')
		throw new Error('adapter has no vite config');
	const plugins = vite.plugins;
	if (plugins === undefined || Array.isArray(plugins))
		throw new Error('adapter has no post plugins');
	return (plugins.post ?? []).map((plugin) => v.parse(hookPlugin, plugin));
}

const configResult = v.object({
	environments: v.object({
		ssr: v.object({
			build: v.object({ rolldownOptions: v.object({ input: v.record(v.string(), v.string()) }) })
		})
	})
});

/** The hooks this adapter's plugins implement, as checked functions rather than Vite's `this`-typed hooks. */
const hookPlugin = v.looseObject({
	name: v.string(),
	enforce: v.optional(v.string()),
	config: v.optional(
		v.pipe(v.function(), v.args(v.tuple([v.object({})])), v.returns(configResult))
	),
	configResolved: v.optional(
		v.pipe(v.function(), v.args(v.tuple([v.object({ root: v.string() })])), v.returns(v.void()))
	),
	resolveId: v.optional(
		v.pipe(v.function(), v.args(v.tuple([v.string()])), v.returns(v.optional(v.string())))
	)
});
type HookPlugin = v.InferOutput<typeof hookPlugin>;

function find(plugins: HookPlugin[], name: string): HookPlugin | undefined {
	return plugins.find((plugin) => plugin.name === name);
}

function runtimeInput(options?: Parameters<typeof adapter>[0]): string | undefined {
	const runtime = find(postPlugins(options), 'vite-plugin-sveltekit-adapter-bun');
	// bundleRuntime reads package.json from the cwd
	const cwd = process.cwd();
	process.chdir(packageDir);
	try {
		return runtime?.config?.({}).environments.ssr.build.rolldownOptions.input['adapter-index'];
	} finally {
		process.chdir(cwd);
	}
}

function tempRoot(entry?: string): string {
	const root = mkdtempSync(join(tmpdir(), 'adapter-bun-'));
	temps.push(root);
	if (entry !== undefined) {
		mkdirSync(join(root, 'src'));
		writeFileSync(join(root, entry), 'export default () => {};\n');
	}
	return root;
}

test('without entry the runtime input is the upstream start-up', () => {
	expect(runtimeInput()).toEndWith('/src/index.js');
	expect(find(postPlugins(), 'adapter-bun-entry')).toBeUndefined();
});

test('with entry the runtime input is entry.js', () => {
	const options = { entry: 'src/main.ts' };
	expect(runtimeInput(options)).toEndWith('/src/entry.js');
	expect(find(postPlugins(options), 'adapter-bun-entry')?.enforce).toBe('pre');
});

test('entry plugin resolves the virtual id against the root', () => {
	const root = tempRoot('src/main.ts');
	const plugin = find(postPlugins({ entry: 'src/main.ts' }), 'adapter-bun-entry');
	plugin?.configResolved?.({ root });
	expect(plugin?.resolveId?.('virtual:adapter-bun/entry')).toBe(join(root, 'src/main.ts'));
	expect(plugin?.resolveId?.('other')).toBeUndefined();
});

test('an absolute entry resolves to itself', () => {
	const root = tempRoot('src/main.ts');
	const absolute = join(root, 'src/main.ts');
	const plugin = find(postPlugins({ entry: absolute }), 'adapter-bun-entry');
	plugin?.configResolved?.({ root: tempRoot() });
	expect(plugin?.resolveId?.('virtual:adapter-bun/entry')).toBe(absolute);
});

test('missing entry fails with the path', () => {
	const root = tempRoot();
	const plugin = find(postPlugins({ entry: 'src/main.ts' }), 'adapter-bun-entry');
	expect(() => plugin?.configResolved?.({ root })).toThrow(
		/adapter-bun: entry module not found: .*src\/main\.ts/
	);
});
