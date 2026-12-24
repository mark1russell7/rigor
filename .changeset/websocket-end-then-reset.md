---
"@mark1russell7/rigor-testkit": patch
---

A WebSocket route of the scripted server with a step `end` and then a step `destroy` closes the connection. Before, Node.js refused the reset, the record had no `closedAt`, and the socket of the server stayed open. The routes use `resetSocket` of `@mark1russell7/rigor-proxy`. PATCH: a bug fix.
