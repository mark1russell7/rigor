---
"@mark1russell7/rigor-testkit": patch
---

The entry `/folder-fixture` has `folderFixture`. A test file copies a folder tree one time. After each test, `undo` puts back each file that the test changed or removed, and removes each new entry. The undo finds the changes by kind, size, modification time and mode, and by a hash for a file with a time near the copy. Its copy grows with the writes of a test, not with the size of the tree. The fixture sends spans, metrics and log records through the global OpenTelemetry API. PATCH: a new entry, before 1.0.0.
