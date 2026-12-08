import { expect, test } from 'bun:test';
import { UPSTREAM_INTEGRITY } from './upstream-data.ts';

const readme = await Bun.file(new URL('../README.md', import.meta.url)).text();

test('readme documents the fork', () => {
	expect(readme).toContain('@sveltejs/adapter-bun');
	expect(readme).toContain('1.0.3');
	expect(readme).toContain('[MIT](LICENSE)');
	expect(readme).toContain(UPSTREAM_INTEGRITY);

	for (const file of [
		'index.js',
		'index.d.ts',
		'src/entry.js',
		'src/env.js',
		'src/handler.js',
		'package.json'
	]) {
		expect(readme).toContain(file);
	}

	expect(readme).toContain('entry');

	for (const field of [
		'devDependencies',
		'scripts',
		'peerDependencies',
		'description',
		'keywords',
		'repository',
		'homepage'
	]) {
		expect(readme).toContain(field);
	}

	const heading = '## Rebasing onto upstream';
	expect(readme).toContain(heading);
	const steps = readme.slice(readme.indexOf(heading) + heading.length);
	expect(steps.match(/^\d+\. /gm)?.length ?? 0).toBeGreaterThanOrEqual(3);
});
