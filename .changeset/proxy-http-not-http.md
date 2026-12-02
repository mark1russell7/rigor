---
"@mark1russell7/rigor-proxy": patch
---

The HTTP framers give the bytes of a stream that cannot be HTTP at once. Before, they held the bytes until the close or 64 KiB. Thus an MQTT reply stopped in the proxy, and its client timed out. PATCH: a bug fix.
