---
"@mark1russell7/rigor-bench": patch
---
The limits of a child have the option `input`: the bytes that the child reads on its standard input. `startProcess` writes them to a pipe, and then closes the pipe. A child that ends before it reads each byte is not a fault. `containerStart` gives a child with an `input` the flag `docker run --interactive`, so the child in the container reads the input. `containerArgv` has the new parameter `interactive`. PATCH: a new option and a new optional parameter before 1.0.0.
