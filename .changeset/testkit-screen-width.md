---
"@mark1russell7/rigor-testkit": patch
---

The new entry `/screen` checks the layout width of a page before a screenshot. `expectScreenWidth` rejects when `innerWidth` is not the width that the check asked for, and `screenWidthFaults` reads a report. PATCH: a compatible feature before 1.0.0.
