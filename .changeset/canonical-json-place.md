---
"@mark1russell7/rigor-generators": patch
---

`canonicalJson` is as fast as before version 0.3.0 again. It finds the place of a bad value only when it throws the error, and it joins the texts of an array one time. The texts and the errors are the same. A bundle with this function is 249 bytes larger.
