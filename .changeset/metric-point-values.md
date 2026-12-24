---
"@mark1russell7/rigor-testkit": minor
---

`metricPoints()` of `captureTelemetry` gives the `type` and the `value` of each point, not only its name and its attributes. The value of a counter or a gauge is a number. The value of a histogram has the count, the sum, the smallest and largest value and the buckets. `OtelMetricPoint` is now a union on the field `type`, with the parts `OtelNumberPoint`, `OtelHistogramPoint` and `OtelExponentialHistogramPoint`.

To move: a test that compares a whole point with `toEqual({ name, attributes })` adds `type` and `value`, or it uses `toMatchObject`. MINOR: before 1.0.0, a change that such a test sees raises MINOR.
