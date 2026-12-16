# @livespec/adapter-bun

## What this is

Private fork of `@sveltejs/adapter-bun` 1.0.3, used by the livespec web app. Licence: [MIT](LICENSE), unchanged from upstream.

The fork adds an `entry` option, so the application owns server start-up, and drops the rejection of unknown `${envPrefix}*` variables. See [Differences from upstream](#differences-from-upstream).

## Usage

Configure the adapter in `vite.config.ts`:

```ts
import adapter from '@livespec/adapter-bun';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter({
				entry: 'src/main.ts',
				envPrefix: 'LIVESPEC_',
				buildOptions: { compile: true }
			})
		})
	]
});
```

The entry module, `src/main.ts`, types its default export with `Entry`:

```ts
import type { Entry } from '@livespec/adapter-bun';

const start: Entry = ({ handler, routes, setOrigin }) => {
	const server = Bun.serve({
		hostname: '127.0.0.1',
		port: Number(process.env.LIVESPEC_PORT ?? 0),
		routes: {
			...routes,
			'/_livespec/health': new Response('ok', { headers: { 'content-type': 'text/plain' } })
		},
		fetch: handler
	});
	setOrigin(`http://127.0.0.1:${server.port}`);
};

export default start;
```

## Entry contract

- `entry` is a module path, resolved against the Vite `root`; absolute paths are kept. A missing file fails the build.
- The default export is called once at start-up with `{ handler, routes, setOrigin }`, where `handler` is the SvelteKit request handler, `routes` are the static asset routes, and `setOrigin(origin)` sets the public origin requests are rewritten onto.
- Origin precedence: `paths.origin` (build time) > `setOrigin` > `ORIGIN` > the per-request `https` derivation. `setOrigin` accepts only `http:` or `https:` URLs, stores their canonical origin, and throws a `TypeError` for anything else, keeping the previous origin. It is ignored, with a warning, when `paths.origin` is set.
- The entry owns `Bun.serve`, the signal handling (SIGINT, SIGTERM) and the `sveltekit:shutdown` event.
- With `entry` set, the adapter does not call `Bun.serve`, and the upstream start-up variables (`SOCKET_PATH`, `HOST`, `PORT`, `REUSE_PORT`, `IPV6_ONLY`, `CONNECTION_IDLE_TIMEOUT`, `BODY_SIZE_LIMIT`, `SHUTDOWN_TIMEOUT`, `DEVELOPMENT`) and `serverOptions` are not read. Request-handling variables (`ORIGIN`, `XFF_DEPTH`, `*_HEADER`) are still read.
- The runtime still requires Bun 1.4 or newer.

## Differences from upstream

| File             | Change                                                                                                                                                                                                                                                                        | Reason                                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `index.js`       | Adds the `entry` option and the `adapter-bun-entry` Vite plugin, which resolves the virtual module `virtual:adapter-bun/entry` to the entry path. With `buildOptions.compile`, runs `Bun.build` in a child process (`compile.js`, new) instead of in the build process.       | The application owns server start-up. Bun 1.4.5 can reuse a stale directory listing and miss the freshly written `adapter-bun.js` (#225). |
| `index.d.ts`     | Adds `entry`, `EntryContext` (with `setOrigin`) and `Entry`.                                                                                                                                                                                                                  | Types for the entry contract.                                                                                                             |
| `src/entry.js`   | New. Checks the Bun version, then calls the entry with `handler`, `routes` and `setOrigin`. It is the bundled start-up input in place of `src/index.js`; `src/index.js` stays unchanged on disk.                                                                              | Bundled start-up input instead of `src/index.js` when `entry` is set.                                                                     |
| `src/handler.js` | Adds `set_origin`, so the entry sets the public origin (`paths.origin` still takes precedence). Its origin is a module-level `let` instead of a `const`.                                                                                                                      | The daemon knows the real loopback port only after binding, so the application owns the public origin.                                    |
| `src/env.js`     | Removes the throw on unknown `${envPrefix}*` variables. The `env` and `*_env` parsers are unchanged.                                                                                                                                                                          | Application-specific `${envPrefix}*` names (not upstream names) were rejected at start-up.                                                |
| `package.json`   | Renamed to `@livespec/adapter-bun`, `private: true`, licence pointer to `LICENSE.md`, `engines.bun` dropped. Also removes `devDependencies`, `scripts`, `description`, `keywords`, `repository` and `homepage`. Pins `dependencies` and `peerDependencies` to exact versions. | Fork identity; the runtime guard in `src/entry.js` and `src/index.js` still enforces Bun 1.4 or newer.                                    |

`README.md`, `test/`, `virtual-entry.d.ts`, `.oxfmtrc.json` and `.oxlintrc.json` are fork-only and not part of the upstream diff. `.oxlintrc.json` extends the root lint config but ignores the upstream-derived files (`index.js`, `index.d.ts`, `src/{assets,env,handler,index}.js`) so they stay close to upstream for rebasing.

## Reproducing the diff

Use a new empty directory for the download. Run the two snippets below in the same shell, because they share `$dir`:

```sh
dir=$(mktemp -d)
cd "$dir"
curl -fsSL https://registry.npmjs.org/@sveltejs/adapter-bun/-/adapter-bun-1.0.3.tgz -o adapter-bun.tgz
echo "sha512-$(openssl dgst -sha512 -binary adapter-bun.tgz | openssl base64 -A)"
# expected: sha512-jnrqedr/fC/iO1O0fxZ1s5akbHO1Vv88kiFqam0sZwu+LQjAVSF+q509SpLADyr4SEegi7D2/bEvfJeinlLFSg==
tar -xzf adapter-bun.tgz
```

Then, from the repository root, diff against the extracted `package/` directory:

```sh
diff -rq -x test -x node_modules -x README.md -x .oxfmtrc.json -x .oxlintrc.json \
	"$dir/package" packages/adapter-bun
```

The output lists only `index.js`, `index.d.ts`, `src/env.js`, `src/handler.js`, `package.json`, `src/entry.js` and `compile.js` (both only in the fork). The `UPSTREAM_ORIGINAL` hashes in `packages/adapter-bun/test/upstream-data.ts` identify the pristine 1.0.3 files.

On the change branch, the baseline commit (`chore(adapter-bun): vendor @sveltejs/adapter-bun 1.0.3`) is a convenience. Squash merges remove it from `main`, so use the tarball as the primary method:

```sh
git diff "$(git log --grep='vendor @sveltejs/adapter-bun' --format=%H -1)" -- packages/adapter-bun
```

## Rebasing onto upstream

1. Download the new upstream tarball, verify its sha512 integrity, and extract it into a new empty directory.
2. On a baseline commit, replace the pristine files (`LICENSE`, `index.js`, `index.d.ts`, `ambient.d.ts`, `src/*.js`) with the new release. Commit it as `chore(adapter-bun): vendor @sveltejs/adapter-bun <version>`.
3. Re-apply the fork commits on top, resolving conflicts in `index.js`, `index.d.ts`, `src/env.js`, `src/handler.js` and `src/entry.js`. Update `package.json` and this README if the version or the change list changes.
4. Update `UPSTREAM_INTEGRITY`, `UNCHANGED_SHA256` and `UPSTREAM_ORIGINAL` in `packages/adapter-bun/test/upstream-data.ts` with the new hashes.
5. Run `bun run check` from the repository root and fix any failure before merging.
