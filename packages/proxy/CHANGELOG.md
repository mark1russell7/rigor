# @mark1russell7/rigor-proxy

## 0.5.3

### Patch Changes

- 9077f9d: The HTTP framers give the bytes of a stream that cannot be HTTP at once. Before, they held the bytes until the close or 64 KiB. Thus an MQTT reply stopped in the proxy, and its client timed out. PATCH: a bug fix.

## 0.5.2

### Patch Changes

- Updated dependencies [b9758a0]
  - @mark1russell7/rigor-chaos@0.5.0
