---
"@mark1russell7/rigor-testkit": patch
---

`getComputedStyle` of the page of `/document` gives each value also as a field, for example `colorScheme`. Before, a field had the value `undefined`, so a component that reads the color scheme of the page took a wrong branch with no error.
