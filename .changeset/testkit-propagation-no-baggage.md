---
"@mark1russell7/rigor-testkit": patch
---

The option `baggage: "none"` of `propagationGate` is for a server that takes no caller baggage. The gate then sends no value and checks only the `traceparent`: the span and the log record of the handler are in the trace of the client, and a call to a third party from the handler has a `traceparent` with the same trace id. The check that a third-party call has no `baggage` header stays. PATCH: a new optional option with a default that keeps the old behavior, before 1.0.0.
