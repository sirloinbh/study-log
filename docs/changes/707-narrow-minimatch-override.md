# Narrow the minimatch override so `npm sbom` works (sirloinbh/study-log#707)

## Purpose

The blanket override `"minimatch": "11.0.3"` forced minimatch 11 onto `glob@7` and `readdir-glob` (through `exceljs` / `archiver`), which declare minimatch 3 and 5. `npm sbom` failed with `ESBOMPROBLEMS`, and those packages could break at runtime.

## Changes

| File                | Before                                                                    | After                                                                                                                                                                                                |
| ------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`      | `"minimatch": "11.0.3"`                                                   | `"minimatch@>=7.0.0 <11.0.8": "11.0.12"`                                                                                                                                                             |
| `package-lock.json` | one hoisted minimatch 11.0.3; `archiver` and `readdir-glob` trees invalid | minimatch 11.0.12 only where the vulnerable range (7.0.0 - 11.0.7) was resolved; minimatch 3.1.5 and 5.1.9 stay for `exceljs`, `archiver` and `readdir-glob` (both are outside the vulnerable range) |

## Verification

- `npm ls minimatch --package-lock-only`: no invalid entries.
- `npm audit`: no minimatch finding (the remaining `exceljs` / `unzipper` / `glob` findings were already there).
- CI runs `npm sbom` and the export tests.
