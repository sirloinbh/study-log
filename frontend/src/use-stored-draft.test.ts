import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { useStoredDraft } from './use-stored-draft';

const stored = () => window.localStorage.getItem('study-log:draft:x');
const start = (value: unknown, active = true) =>
  renderHook(
    (props: { value: unknown; active: boolean }) => useStoredDraft('x', props.value, props.active),
    {
      initialProps: { value, active },
    },
  );

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
});
afterEach(() => vi.useRealTimers());

test('typing writes once, after a pause', () => {
  const write = vi.spyOn(Storage.prototype, 'setItem');
  const { rerender } = start('a');
  rerender({ value: 'ab', active: true });
  rerender({ value: 'abc', active: true });
  expect(stored()).toBeNull();
  vi.advanceTimersByTime(500);
  expect(stored()).toBe('"abc"');
  expect(write).toHaveBeenCalledTimes(1);
  write.mockRestore();
});

test('leaving the page or the screen writes at once', () => {
  const { rerender, unmount } = start('a');
  window.dispatchEvent(new Event('pagehide'));
  expect(stored()).toBe('"a"');
  rerender({ value: 'ab', active: true });
  unmount();
  expect(stored()).toBe('"ab"');
});

test('an emptied value clears the draft and drops a waiting write', () => {
  const { rerender, unmount } = start('a');
  rerender({ value: undefined, active: true });
  unmount();
  expect(stored()).toBeNull();
});

test('an inactive draft stays as it was, with the last text typed before', () => {
  const { rerender } = start('a');
  rerender({ value: undefined, active: false });
  expect(stored()).toBe('"a"');
});
