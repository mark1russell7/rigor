# @mark1russell7/rigor-proxy

## 0.5.4

### Patch Changes

- 5457322: `close()` of a fault proxy ends also after a reset that meets a shutdown. Node.js refuses the reset of a socket whose shutdown still runs, and that socket gives no `close`, so `close()` waited with no end. The new function `resetSocket(socket)` waits for the end of the shutdown, and then it resets the socket. PATCH: a bug fix and a new export, before 1.0.0.

## 0.5.3

### Patch Changes

- 9077f9d: The HTTP framers give the bytes of a stream that cannot be HTTP at once. Before, they held the bytes until the close or 64 KiB. Thus an MQTT reply stopped in the proxy, and its client timed out. PATCH: a bug fix.

## 0.5.2

### Patch Changes

- Updated dependencies [b9758a0]
  - @mark1russell7/rigor-chaos@0.5.0
