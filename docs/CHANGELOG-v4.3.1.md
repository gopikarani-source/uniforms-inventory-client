# Uniforms Inventory v4.3.1 (5 Dec 2026)

Built on v4.3.0. No data change (schema 6 stays); nothing was applied to the data. The Antigravity app was not changed
(its two billing workbooks were only read, for the cell references). Source of v4.3.0: `uniforms-inventory-v4.3.0-source.zip`.

- **Review list of the Segment / BU / Region suggestions**: `docs/segment-bu-region-suggestions.xlsx`, built read-only by
  `node scripts/build-class-review.mjs [db.json] [out.xlsx]` from the helper's suggestions. Sheets: Instructions,
  Customers (current, suggested, source file and sheet / cell, matched contracts, confidence, conflict, notes, Keep?,
  Final Segment / BU / Region), Sites (current, inherited, suggested override, source, confidence, Keep?, finals) and
  Summary (counts per value, records with no suggestion, conflicts). When a customer's sites disagree, the most common
  value is suggested for the customer (marked Low) and the other sites get an override.
- **Upload the reviewed file back** through Masters > Customers > Import or Masters > Sites > Import (server/classreview.js):
  the import recognises the Customers / Sites sheets with a Keep? column and reads both whichever page it is uploaded from.
  Keep? = Yes uses the suggestion, Edit uses the Final columns (a blank Final falls back to the suggestion), No or blank
  leaves the row as it is. Only Segment, Business unit and Region are written; customers first, then sites (a site value
  equal to what it already inherits is not written). One import batch, undoable from Recent imports or Settings > Data
  import. Errors are listed by sheet and row in the preview.
- Tests: `scripts/api-test-v431.mjs` (run inside `test:api`) builds the review file from the test data, sets Yes, Edit,
  No and an invalid Keep?, previews through both imports, commits, checks the values and that nothing else changed,
  and undoes the batch.
