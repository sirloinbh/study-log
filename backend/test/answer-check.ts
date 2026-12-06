import { operations } from '../src/openapi.js';
import { responseProblems } from './standard/response.js';

// Every real success answer of the listed route groups is checked against the `response` schema of its operation in
// src/openapi.ts (#670), so each API test that already calls a route also checks what it sends. Other groups join
// the list when their routes get `response` schemas.
const checkedPrefixes = ['/api/coding', '/api/exercise'];

const patterns = Object.entries(operations).map(([route, operation]) => {
  const [method, path] = route.split(' ');
  return {
    route,
    method,
    operation,
    // Fewer parameters means a more specific route ('/goals/today' before '/goals/:id').
    params: (path!.match(/:/g) ?? []).length,
    matches: new RegExp(`^${path!.replace(/:\w+/g, '[^/]+')}$`),
  };
});

/** Throws when a success answer of a checked route does not match its response schema. */
export function checkAnswer(method: string, url: string, status: number, data: unknown) {
  const path = url.split('?')[0];
  if (!checkedPrefixes.some((prefix) => path!.startsWith(prefix))) return;
  const found = patterns
    .filter((candidate) => candidate.method === method && candidate.matches.test(path!))
    .sort((a, b) => a.params - b.params)[0];
  if (!found?.operation.response || status !== found.operation.status[0]) return;
  const problems = responseProblems(operations, found.route, { status, data });
  if (problems.length > 0) throw new Error(`${found.route}: ${problems.join('; ')}`);
}
