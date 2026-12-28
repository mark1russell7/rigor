---
"@mark1russell7/rigor-chaos": patch
---

New exports `parseHistory` and `historyVerdict`: the check of a history of a key-value store for linearizability, with a register for each key. The history is one line of JSON for each operation. The new export `linearizable` is the same search for each object with a sequential law.
