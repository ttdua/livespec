// Fork-only: types the virtual module the `adapter-bun-entry` Vite plugin resolves to the app's entry.
declare module 'virtual:adapter-bun/entry' {
	const start: import('./index.js').Entry;
	export default start;
}
