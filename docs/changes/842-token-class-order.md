# 842. Keep the class order valid for both design token versions

- Why: The token package 1.2.0 defines the class `text-stat`, so the class sorting of Prettier puts it in another place than with 1.1.1. The format check would fail in the sync PR that brings the new version.
- `text-stat` is a string of its own, so both token versions accept the order. The rendered classes stay the same.
