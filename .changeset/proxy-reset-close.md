---
"@mark1russell7/rigor-proxy": patch
---

`close()` of a fault proxy ends also after a reset that meets a shutdown. Node.js refuses the reset of a socket whose shutdown still runs, and that socket gives no `close`, so `close()` waited with no end. The new function `resetSocket(socket)` waits for the end of the shutdown, and then it resets the socket. PATCH: a bug fix and a new export, before 1.0.0.
