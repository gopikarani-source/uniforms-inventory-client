# Uniforms Inventory v4.4.2 (11 Dec 2026)

A launcher fix for "the app is not opening". Built on v4.4.1. Data schema 7 as before: no upgrade step, the live data
is not changed. The previous app and data were copied to `_backup_v4.4.1` first (three source workbooks under
`data\source` could not be copied there because the path was too long for Windows; the originals are still in
`data\source`). The Antigravity app was not changed. A copy of `data\db.json` taken before any change is in
`data\backups\manual-2026-12-11-before-fix`.

## What went wrong

The app itself was fine: `data\db.json` is valid and at schema 7, the v4.4.1 web build matched, no old process held
port 3000, and the server starts and signs in normally.

On 11 Dec 2026 `Start Uniforms.bat` was double-clicked inside `uniforms-inventory-v4.4.1-source`, the unzipped source
copy that sits inside the app folder. That copy has no `data` folder and no web build, so the launcher started a
fresh install there. The folder path inside OneDrive is so long that Windows could not write part of the downloaded
packages (for example `@mantine/hooks`), so the build stopped with "Failed to resolve entry for package" and the app
never opened. Had it opened, it would have been an empty app without your data.

## Fixed
- `Start Uniforms.bat` (and `start.sh`): when the folder has no `data\db.json` but the folder above has the app and its
  data, it says so and starts the real app from the folder above. The same launcher was put into the unzipped
  `uniforms-inventory-v4.4.1-source` folder, so double-clicking it there now opens the real app too.
- When the install or the build fails, the launcher now says that a very long folder path (often inside OneDrive) can
  cause it, and to move the folder to a short path such as `C:\Uniforms`.

## Changed
- README: the source zip is for a new installation or for IT, to be unzipped to a short path outside OneDrive and
  outside the app folder; it holds none of your data.

## Release steps
- Version 4.4.2 in `package.json`, `api/package.json`, `package-lock.json`, `README.md` and `docs/Roles-and-permissions.md`.
- `npm run docs:index` (index.md regenerated), `npm test`, `npm run build`, `node scripts/make-source-zip.mjs`
  (`uniforms-inventory-v4.4.2-source.zip`).
