import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseEnv } from 'node:util';

import { listenHost, sharedAuth } from '../src/standard/auth.js';

// #755: a fresh checkout starts by following the README, with .env copied from .env.example.
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const example = parseEnv(read('.env.example'));

test('the API starts from .env.example without the sign-in, on this computer only', () => {
  const warnings: string[] = [];
  const auth = sharedAuth(example, (message) => void warnings.push(message));
  assert.equal(auth, undefined);
  assert.equal(warnings.length, 1);
  assert.equal(listenHost(false, example), '127.0.0.1');
});

test('.env.example names every variable that compose.yaml reads', () => {
  // The deploy script sets IMAGE_TAG itself, and its comment in .env.example says not to put it there.
  const used = new Set(
    [...read('compose.yaml').matchAll(/(?<!\$)\$\{([A-Z0-9_]+)/g)].map((match) => match[1]!),
  );
  used.delete('IMAGE_TAG');
  assert.ok(used.has('OWNER_USER_ID'));
  assert.deepEqual(
    [...used].filter((name) => !(name in example)),
    [],
  );
});
