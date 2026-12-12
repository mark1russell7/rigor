---
"@mark1russell7/rigor-bench": patch
"@mark1russell7/rigor-testkit": patch
---

Read each output that grows in chunks. `superviseCases` reads only the new bytes of the progress file at each poll, and a bad line gives a `SyntaxError` with the file, the line, the fault and the start of the line. The deopt count of `eventProbe` reads only the new bytes of the trace. `codeStamp` hashes each data file in chunks, with the same hash as before. The READMEs give the size where each reader fails.
