# Count PDF pages in one pass over the object streams (#789)

## What changed

- The page counter searches for `endstream` once per position instead of once per object stream marker, stops when there is none, and looks at no more than 10,000 object streams.

## Tests

- `backend/test/extraction-limits.test.ts`: about 1 MB of markers without a stream end, and with one at the very end, are counted quickly.
