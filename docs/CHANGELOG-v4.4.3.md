# Uniforms Inventory v4.4.3 (17 Dec 2026)

A fix for Masters > Billing workbook: "unable to choose more than 1 workbook". Built on v4.4.2. Data schema 7 as
before: no upgrade step, the live data is not changed and no billing load was applied. A copy of `data\db.json` taken
before any change is in `data\backups\manual-2026-12-17-before-v4.4.3`; its checksum was the same at the end. The
Antigravity app was not changed.

## What went wrong

The file dialog behind "Choose workbooks" did allow several files, but only when both were selected together with
Ctrl held down in the same dialog. Choosing a file a second time replaced the first one instead of adding to it, so
picking the Industrial workbook and then the Residential workbook (the natural way) always left just one file, and
the preview never had both. There was no drop zone and no way to remove a single file.

## Fixed
- Choosing files now ADDS them to the list. The Industrial and the Residential workbook can be picked together (hold
  Ctrl) or one after the other; after the first file the button reads "Add workbooks". A file with the same name
  replaces its earlier copy, so nothing is listed twice.
- A drop zone around the button: drop one or several .xlsx / .xlsm workbooks at once. Other file types are skipped
  with a message.
- Each chosen file is listed with an Industrial / Residential tag and an X to remove it; the preview runs again with
  the files that are left.
- With only one workbook chosen the page says to add the other one (contracts are closed only when both workbooks are
  in the same preview, as before).
- All chosen files go to the preview and to Apply as one batch (one undoable import), as before. When a second file
  is added while a preview is still running, only the newest preview is shown.

## Checked
`node scripts/ui-check-v443.mjs`, in installed Edge and Chrome, on a test copy of the data, with the two 4 Dec 2026
workbooks in `data\source`: both files at once, one after the other, remove one, the same file again, and drag and
drop of both. 30 of 30 checks passed, no page errors. Every two-file preview equals the v4.4.1 report: 189 contracts
(5 new, 184 updated), 36 contracts to close, 10 rate table changes, April 2026 budget after the load Rs 8,27,550,
October 2026 Rs 9,01,300. Apply was not clicked. Screenshots in `docs\screenshots-v4.4.3`.

## Release steps
- Version 4.4.3 in `package.json`, `api/package.json`, `package-lock.json`, `README.md` and `docs/Roles-and-permissions.md`.
- `npm run docs:index` (index.md regenerated), `npm test`, `npm run build`, `node scripts/make-source-zip.mjs`
  (`uniforms-inventory-v4.4.3-source.zip`).
