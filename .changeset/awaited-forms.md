---
"@mark1russell7/rigor-testkit": patch
---

`unawaitedProperties` follows three more forms of a property test: a function that an object holds, a promise with `then(ok, failed)`, and a function that a test imports by the name of a package of the folder. The object can also be the result of a function. A lost promise is now at the call in the test, and an awaited one is no finding. `unawaitedPropertiesOf` takes each `package.json` in its record. When the second function of `then` does nothing, the check still reports the lost failure.
