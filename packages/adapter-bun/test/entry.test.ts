import { expect, mock, spyOn, test } from 'bun:test';

test('the entry gets the handler, routes and setOrigin and no server is started', async () => {
	const start = mock((_context: unknown) => {});
	const handler = () => {};
	const set_origin = () => {};
	const routes = {};
	await mock.module('virtual:adapter-bun/entry', () => ({ default: start }));
	await mock.module('../src/handler.js', () => ({ handler, set_origin }));
	await mock.module('../src/assets.js', () => ({ routes }));
	const serve = spyOn(Bun, 'serve');
	try {
		// a variable specifier keeps tsc from resolving the untyped vendored module
		const specifier = '../src/entry.js';
		await import(specifier);

		expect(start.mock.calls).toEqual([[{ handler, routes, setOrigin: set_origin }]]);
		expect(serve).not.toHaveBeenCalled();
	} finally {
		serve.mockRestore();
	}
});
