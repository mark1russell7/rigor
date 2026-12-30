---
"@mark1russell7/rigor-testkit": patch
---

New helpers for the runs of tests. `tempFolders` (entry `/temp-folders`) gives temporary folders that go away at the end of each test. `waitUntil` (entry `/wait-until`) waits until a condition holds, and its error has the last value. `fakeFetch` (entry `/fake-fetch`) gives scripted answers and keeps a record of each call. The entry `/child` gets `startChild`, `childGroup` and `reservePort`. `stopAll` of a group of child servers now also stops a server that is not ready.
