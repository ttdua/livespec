import { expect, test } from 'bun:test';
import * as v from 'valibot';
import { UNCHANGED_SHA256 } from './upstream-data.ts';

const root = new URL('..', import.meta.url);

async function sha256(file: string): Promise<string> {
	const bytes = await Bun.file(new URL(file, root)).bytes();
	return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
}

async function hashAll(expected: Record<string, string>): Promise<Record<string, string>> {
	const entries = await Promise.all(
		Object.keys(expected).map(async (file) => [file, await sha256(file)] as const)
	);
	return Object.fromEntries(entries);
}

test('unchanged upstream files match 1.0.3', async () => {
	expect(await hashAll(UNCHANGED_SHA256)).toEqual(UNCHANGED_SHA256);
});

test('manifest is the livespec fork', async () => {
	const manifest = v.parse(
		v.object({
			name: v.string(),
			license: v.string(),
			dependencies: v.record(v.string(), v.string()),
			peerDependencies: v.record(v.string(), v.string())
		}),
		await Bun.file(new URL('package.json', root)).json()
	);
	expect(manifest.name).toBe('@livespec/adapter-bun');
	expect(manifest.license).toBe('SEE LICENSE IN LICENSE.md');
	expect(manifest.dependencies).toEqual({
		'@sveltejs/adapter-server': '0.2.0',
		'bun-types': '1.4.5'
	});
	expect(manifest.peerDependencies).toEqual({ '@sveltejs/kit': '3.5.0' });
});
