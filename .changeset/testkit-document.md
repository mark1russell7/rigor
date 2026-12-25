---
"@mark1russell7/rigor-testkit": patch
---

New entries for tests of browser code in Node.js, with no dependency:

- `/document`: `openTestPage` opens a small page with its tree, events, focus, forms, shadow roots, observers and frames. `left` counts what a component leaves in the page.
- `/indexed-db`: `fakeIndexedDb` is a store in memory with versions and transactions that undo their writes. `fakeLocks` gives the locks of each tab.
