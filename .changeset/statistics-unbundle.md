---
"@mark1russell7/rigor-statistics": patch
---

The build has one output file for each source file, as `rigor-generators` has. A bundler thus drops each file that a user does not import. With esbuild, a bundle that imports only `median` goes from 731 to 337 bytes. With Rolldown, it goes from 447 to 327 bytes. No name and no signature changes. PATCH: a change of the build only.
