# @livespec/adapter-bun

## What this is

Private fork of `@sveltejs/adapter-bun` 1.0.4, used by the livespec web app. Licence: [MIT](LICENSE), unchanged from upstream.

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
- This repository requires Bun 1.5 or newer. The runtime guard stays at upstream's Bun 1.4.

## Differences from upstream

| File             | Change                                                                                                                                                                                                                                                                        | Reason                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `index.js`       | Adds the `entry` option and the `adapter-bun-entry` Vite plugin, which resolves the virtual module `virtual:adapter-bun/entry` to the entry path.                                                                                                                             | The application owns server start-up.                                                                  |
| `index.d.ts`     | Adds `entry`, `EntryContext` (with `setOrigin`) and `Entry`.                                                                                                                                                                                                                  | Types for the entry contract.                                                                          |
| `src/entry.js`   | New. Checks the Bun version, then calls the entry with `handler`, `routes` and `setOrigin`. It is the bundled start-up input in place of `src/index.js`; `src/index.js` stays unchanged on disk.                                                                              | Bundled start-up input instead of `src/index.js` when `entry` is set.                                  |
| `src/handler.js` | Adds `set_origin`, so the entry sets the public origin (`paths.origin` still takes precedence). Its origin is a module-level `let` instead of a `const`.                                                                                                                      | The daemon knows the real loopback port only after binding, so the application owns the public origin. |
| `src/env.js`     | Removes the throw on unknown `${envPrefix}*` variables. The `env` and `*_env` parsers are unchanged.                                                                                                                                                                          | Application-specific `${envPrefix}*` names (not upstream names) were rejected at start-up.             |
| `package.json`   | Renamed to `@livespec/adapter-bun`, `private: true`, licence pointer to `LICENSE.md`, `engines.bun` dropped. Also removes `devDependencies`, `scripts`, `description`, `keywords`, `repository` and `homepage`. Pins `dependencies` and `peerDependencies` to exact versions. | Fork identity; the runtime guard in `src/entry.js` and `src/index.js` still enforces Bun 1.4 or newer. |

`README.md`, `test/`, `virtual-entry.d.ts`, `.oxfmtrc.json` and `.oxlintrc.json` are fork-only and not part of the upstream diff. `.oxlintrc.json` extends the root lint config but ignores the upstream-derived files (`index.js`, `index.d.ts`, `src/{assets,env,handler,index}.js`) so they stay close to upstream for rebasing.

## Reproducing the diff

Use a new empty directory for the download. Run the two snippets below in the same shell, because they share `$dir`:

```sh
dir=$(mktemp -d)
cd "$dir"
curl -fsSL https://registry.npmjs.org/@sveltejs/adapter-bun/-/adapter-bun-1.0.4.tgz -o adapter-bun.tgz
echo "sha512-$(openssl dgst -sha512 -binary adapter-bun.tgz | openssl base64 -A)"
# expected: sha512-554WS75O9U3a/w+OimCZeuMT+tDGkJzQJTi7Fuo8SYZHqpUCE4I7d602ujE0xf4uRVEoxsR06xiI54D1CV07Hg==
tar -xzf adapter-bun.tgz
```

Then, from the repository root, diff against the extracted `package/` directory:

```sh
diff -rq -x test -x node_modules -x README.md -x .oxfmtrc.json -x .oxlintrc.json \
	-x virtual-entry.d.ts \
	"$dir/package" packages/adapter-bun
```

The output lists only `index.js`, `index.d.ts`, `src/env.js`, `src/handler.js`, `package.json` and `src/entry.js` (only in the fork). The `UPSTREAM_ORIGINAL` hashes in `packages/adapter-bun/test/upstream-data.ts` identify the pristine 1.0.4 files.

## Rebasing onto upstream

1. Download the new upstream tarball, verify its sha512 integrity, and extract it into a new empty directory.
2. Download the current upstream release (see [Reproducing the diff](#reproducing-the-diff)) into another new empty directory. It is the merge base.
3. Merge each changed upstream file into the fork with `git merge-file`, from the repository root. Set `old` and `new` to the two extracted `package/` directories first:

   ```sh
   old=/path/to/current/package # merge base
   new=/path/to/new/package
   for f in index.js index.d.ts src/env.js src/handler.js; do
   	git merge-file "packages/adapter-bun/$f" "$old/$f" "$new/$f" || echo "resolve: $f"
   done
   ```

   Copy the files the fork does not change (`LICENSE`, `ambient.d.ts`, `src/assets.js`, `src/index.js`) and any new upstream file from `$new`. Check that `src/entry.js` still matches `src/index.js`. Update `package.json` and this README if the version or the change list changes. Do not commit the pristine files on their own: they do not type-check against `apps/web`, so the pre-commit hook refuses them.

4. Update `UPSTREAM_INTEGRITY`, `UNCHANGED_SHA256` and `UPSTREAM_ORIGINAL` in `packages/adapter-bun/test/upstream-data.ts` with the new hashes.
5. Run `task check` from the repository root and fix any failure before merging.
