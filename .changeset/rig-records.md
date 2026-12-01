---
"@mark1russell7/rigor-testkit": patch
---

Add the rig records of other repositories to the entry `/rigs`. A file of the format `rigor-rig-records/1` holds the rigs of one repository. The field `sources` of a map names these files. `readRigSources` reads them with a given read function, and `joinRigs` adds their rigs to the map and tells the problems of the join.
