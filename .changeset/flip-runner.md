---
"@mark1russell7/rigor-testkit": patch
---

The new entry `/flip` and the new bin `rigor-flip` run the flip test of a gate. The clean copy must pass, and each fault must turn the check red for the reason that the fault states. A check that is red for any other reason, for example a crash, does not hold. PATCH: a new entry and a new bin before 1.0.0.
