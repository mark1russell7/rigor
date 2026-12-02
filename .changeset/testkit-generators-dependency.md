---
"@mark1russell7/rigor-testkit": patch
---

`@mark1russell7/rigor-generators` is a dependency, not an optional peer. Thus `npx -p @mark1russell7/rigor-testkit rigor-rigs check` starts with no other package. The entry `/behavior` imports it directly.
