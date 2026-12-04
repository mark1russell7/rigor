---
"@mark1russell7/rigor-bench": patch
---

The entry `/fresh` exports `limitStopOf`, `LimitStop` and `HEAP_OUT`. The function `limitStopOf` gives the limit that stopped a child: `time`, `memory` or `heap`. A heap stop is the fatal error of V8 at its heap limit, in `stderr` or in `stdout`. V8 sets this limit from the memory of the container, so it can stop a child below the memory limit of the container. The fresh runner uses the function for its skips.
