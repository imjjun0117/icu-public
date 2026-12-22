import { afterEach, expect, test, vi } from 'vitest';
import { observeChartResize } from './observeChartResize';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('coalesces a width transition into one resize and cancels pending work on disposal', () => {
  vi.useFakeTimers();
  let notify: () => void = () => {};
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
  const element = document.createElement('div');
  const resize = vi.fn();
  const pending = vi.fn();
  const stop = observeChartResize(element, resize, pending);
  expect(observe).toHaveBeenCalledWith(element);
  for (let frame = 0; frame < 12; frame++) {
    notify();
    vi.advanceTimersByTime(16);
  }
  expect(resize).not.toHaveBeenCalled();
  expect(pending).toHaveBeenLastCalledWith(true);
  vi.advanceTimersByTime(80);
  expect(resize).toHaveBeenCalledOnce();
  expect(pending).toHaveBeenLastCalledWith(false);
  notify();
  stop();
  vi.advanceTimersByTime(80);
  expect(resize).toHaveBeenCalledOnce();
  expect(disconnect).toHaveBeenCalledOnce();
});
