// Runs one `Bun.build` in its own process: the `adapt` process has resolved files in the output
// directory before the adapter wrote the handoff module, and Bun 1.4.5 can reuse that cached
// directory listing and fail with `Could not resolve` (livespec #225, oven-sh/bun#38212).

/**
 * @param {unknown} value
 * @returns {value is import('bun').BuildConfig}
 */
function isBuildConfig(value) {
	return (
		typeof value === 'object' &&
		value !== null &&
		'entrypoints' in value &&
		Array.isArray(value.entrypoints)
	);
}

/** @type {unknown} */
const config = JSON.parse(await Bun.stdin.text());
if (!isBuildConfig(config)) throw new Error('adapter-bun: the compile process got no build config');

const result = await Bun.build({ ...config, throw: false });
// BuildMessage properties are not enumerable, so the fields are copied out explicitly
const logs = result.logs.map((log) => ({ level: log.level, message: log.message }));
process.stdout.write(JSON.stringify({ success: result.success, logs }));
