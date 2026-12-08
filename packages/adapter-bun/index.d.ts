import type { Adapter } from '@sveltejs/kit';
import './ambient.js';

export interface EntryContext {
	/** The SvelteKit request handler. */
	handler: (request: Request, server: import('bun').Server<undefined>) => Promise<Response>;
	/** The static asset routes generated at build time. */
	routes: import('bun').Serve.Routes<undefined, string>;
	/** Sets the public origin requests are rewritten onto; overrides ORIGIN, not paths.origin. */
	setOrigin: (origin: string) => void;
}

/** The required default export of the `entry` module. */
export type Entry = (context: EntryContext) => void | Promise<void>;

interface AdapterOptions {
	/**
	 * A module, resolved against the Vite `root` (absolute paths are kept), that owns server
	 * start-up. Its default export is an `Entry`. When set, the adapter does not call
	 * `Bun.serve`, and the start-up variables of the upstream adapter (`HOST`, `PORT`,
	 * `SOCKET_PATH`, ...) are not read.
	 */
	entry?: string;
	/**
	 * The directory to build the server to.
	 * @default 'build'
	 */
	out?: string;
	/**
	 * Generate `.br` and `.gz` variants of client and prerendered assets during the
	 * build. The server negotiates `Accept-Encoding` per request, preferring
	 * brotli over gzip. Ignored when `buildOptions.compile` is set, because embedded
	 * assets are imported by identity path.
	 * @default false
	 */
	precompress?: boolean;
	/**
	 * If you need to change the name of the environment variables used to configure
	 * the deployment (for example, to deconflict with environment variables you
	 * don't control), you can specify a prefix:
	 *
	 * ```js
	 * envPrefix: 'MY_CUSTOM_'
	 * ```
	 *
	 * ```sh
	 * MY_CUSTOM_HOST=127.0.0.1 \
	 * MY_CUSTOM_PORT=4000 \
	 * bun ./build
	 * ```
	 */
	envPrefix?: string;
	/**
	 * Default options passed to `Bun.serve`. Environment variables take precedence.
	 * The options must be JSON-serializable.
	 */
	serverOptions?: Pick<
		import('bun').Serve.Options<never>,
		| 'development'
		| 'hostname'
		| 'port'
		| 'idleTimeout'
		| 'maxRequestBodySize'
		| 'reusePort'
		| 'unix'
		| 'ipv6Only'
	>;
	/**
	 * Options for the `Bun.build` call that turns the server into an executable. Set `compile`
	 * to create one; if it does not specify an outfile, the executable is written to
	 * `<out>/server`. The entrypoint, output directory, top-level target, and module format
	 * are reserved. Without `compile`, the server is built by Vite and these options are ignored.
	 * @default {}
	 */
	buildOptions?: Pick<
		import('bun').BuildConfig,
		| 'sourcemap'
		| 'minify'
		| 'bytecode'
		| 'banner'
		| 'footer'
		| 'drop'
		| 'features'
		| 'optimizeImports'
		| 'external'
		| 'compile'
	>;
}

export default function plugin(options?: AdapterOptions): Adapter;
