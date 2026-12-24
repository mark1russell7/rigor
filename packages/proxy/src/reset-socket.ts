import type { Socket } from "node:net";

/**
 * This function resets a TCP socket, and the socket always gives its `close`. Use it in place of `resetAndDestroy()`.
 *
 * Node.js refuses the reset of a socket whose shutdown still runs. Then the socket gives an `EINVAL` error and no
 * `close`, so a server with that socket never closes. Such a socket has no bytes to write. Thus its reset waits for the
 * end of the shutdown, which is the `finish` of the socket. Each other socket gets its reset at once.
 */
export function resetSocket(socket: Socket): void {
  // The shutdown starts when the socket ended and its last byte is out. `finish` tells that the shutdown is complete.
  const shutdownRuns = socket.writableEnded && !socket.writableFinished && socket.writableLength === 0;
  if (shutdownRuns && !socket.destroyed) socket.once("finish", () => socket.resetAndDestroy());
  else socket.resetAndDestroy();
}
