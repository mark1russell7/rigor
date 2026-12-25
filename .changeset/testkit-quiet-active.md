---
"@mark1russell7/rigor-testkit": patch
---

New entry `/network-quiet`: `watchNetwork` waits until a page has no open request, and it leaves out the streams that the caller names. At the limit, `NetworkBusyError` gives the open requests.

New entry `/otel-active`: `startCapture` starts a telemetry capture with the async context and the propagator of a host. It throws when a global part is already set, because the capture then stays empty.
