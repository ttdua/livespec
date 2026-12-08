import start from 'virtual:adapter-bun/entry';
import { handler, set_origin } from './handler.js';
import { routes } from './assets.js';

// nothing enforces `engines.bun` at install time, and the build may have run on a newer Bun.
// order() rather than satisfies(): a range would reject canary builds such as 1.5.0-canary.1
if (Bun.semver.order(Bun.version, '1.4.0') < 0) {
	throw new Error(
		`@sveltejs/adapter-bun requires Bun 1.4 or newer, but this is Bun ${Bun.version}`
	);
}

await start({ handler, routes, setOrigin: set_origin });
