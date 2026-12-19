---
"@mark1russell7/rigor-testkit": patch
---

The entry `/otel` has a probe of the span ends. `capture.spanEnds` records each span that starts, each call of its `end()` and its end in the SDK. `assertSpansEnded(capture)` names each span with no end, which the SDK does not export, and each span that ended more than one time, which the SDK drops with only a diag message. `spanEndFaults` gives the two lists as data, and `createSpanEndProbe` makes a probe for a tracer provider of your own. PATCH: new exports, before 1.0.0.
