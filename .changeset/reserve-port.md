---
"@mark1russell7/rigor-testkit": patch
---

`reservePort` of the entry `/child` gives a port to a program that needs its port before its start. It holds the port until `release()`. Use the port 0 and `startChildServer` for each program that accepts them.
