---
"@mark1russell7/rigor-chaos": patch
---

`transactionVerdict` tells if a history of transactions is strictly serializable, and `parseTransactions` reads such a history from lines of JSON. It refuses a write skew, a lost update, a dirty read and a long fork, which a check of each key apart cannot see. The README gives the cost of both checks as a law of the length and of the count of clients, with the knee. PATCH: new exports before 1.0.0.
