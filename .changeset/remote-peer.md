---
"@mark1russell7/rigor-testkit": patch
---

The new entry `/http-peer` starts a scripted server of the entry `/http` in another process, for example in a container. `startRemotePeer` sends the script of one case to a control server, and reads the records of the peer from it. The new bin `rigor-peer` is the control server as a program.
