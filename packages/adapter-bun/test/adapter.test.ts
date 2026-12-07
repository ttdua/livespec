import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import adapter from '../index.js';

interface HookPlugin {
	name: string;
	enforce?: string;
	config?: (config: object) => {
		environments: { ssr: { build: { rolldownOptions: { input: Record<string, string> } } } };
	};
	configResolved?: (config: { root: string }) => void;
	resolveId?: (id: string) => string | undefined;
}

const packageDir = new URL('..', import.meta.url).pathname;
const temps: string[] = [];

afterEach(() => {
	for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function postPlugins(options?: Parameters<typeof adapter>[0]): HookPlugin[] {
	const post = (adapter(options).vite as { plugins?: { post?: unknown } } | undefined)?.plugins
		?.post;
	return [post].flat(Infinity) as HookPlugin[];
}

function find(plugins: HookPlugin[], name: string): HookPlugin | undefined {
	return plugins.find((plugin) => plugin.name === name);
}

function runtimeInput(options?: Parameters<typeof adapter>[0]): string | undefined {
	const runtime = find(postPlugins(options), 'vite-plugin-sveltekit-adapter-bun');
	// bundleRuntime reads package.json from the cwd
	const cwd = process.cwd();
	process.chdir(packageDir);
	try {
		const config = runtime?.config?.({});
		return config?.environments.ssr.build.rolldownOptions.input['adapter-index'];
	} finally {
		process.chdir(cwd);
	}
}

function tempRoot(entry?: string): string {
	const root = mkdtempSync(join(tmpdir(), 'adapter-bun-'));
	temps.push(root);
	if (entry) {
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
