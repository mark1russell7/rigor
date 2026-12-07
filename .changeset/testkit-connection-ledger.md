---
"@mark1russell7/rigor-testkit": patch
---

The entry `/http` has a connection ledger. `createConnectionLedger` records each TCP connection of a peer: its open and end times on one monotonic clock, the side that ended it, how it ended, and the bytes in each direction. `ledger.end(n)` ends the connection `n` from the peer. The option `ledger` of `startScriptedServer` tracks each connection of the server, and `attach` tracks a raw TCP server. The gates `quietWithin` and `nextEvent` read the stream of events with a time limit, and `connectionsOf` gives the records of a list of events.
