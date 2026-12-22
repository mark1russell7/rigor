---
"@mark1russell7/rigor-mutation": patch
---

`scores --test-files` expects only the test files that match the Vitest config of the lane. The Vitest of the package resolves the config, with its `include`, its `exclude` and its `root`. Before, a lane with an `include` list failed for each related test file that the list leaves out. A test file that matches the config and that the report does not read still fails. When the check cannot read the config, it expects each related test file as before, and the reason tells it. PATCH: a bug fix.
