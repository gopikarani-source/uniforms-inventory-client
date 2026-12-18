# Changelog: vX.Y.Z (DD Mon YYYY)

One line on what this version is for. The previous version's app and data were copied to `_backup_vX.Y` first.

## Added
-

## Changed
-

## Fixed
-

## Release steps
- Bump `version` in `package.json` and the title of `README.md`.
- Regenerate `index.md` for this version: `npm run docs:index` (also runs before `npm run build`). index.md must be regenerated for every version.
- `npm test`, then `npm run build`.
