export const fileURLToPath = () => '/app/server/module.js';
export const pathToFileURL = (p) => new globalThis.URL(`file://${p}`);
export const URL = globalThis.URL;
export const URLSearchParams = globalThis.URLSearchParams;
export default { fileURLToPath, pathToFileURL, URL, URLSearchParams };
