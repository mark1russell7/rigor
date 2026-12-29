---
"@mark1russell7/rigor-testkit": patch
---

The entries `/model`, `/metamorphic`, `/arbitrary` and `/property-limit` work with `fast-check` 5 and with `fast-check` 4. The peer range is `^4.0.0 || ^5.0.0`. No export changes, and with version 4 the types stay the same.

With `fast-check` 5, `fc.assert` always gives a promise. Thus `runModel` and `checkRelations` also give a promise there, and a test must wait for it: `await runModel(...)`. With version 4, they throw at once, as before.

The time limit of `/property-limit` is a global plugin with `fast-check` 5, because version 5 removed the parameter `interruptAfterTimeLimit`.

With both versions, an error that `change` or `param` of a relation throws is now a break of that relation. The other relations still get their check.
