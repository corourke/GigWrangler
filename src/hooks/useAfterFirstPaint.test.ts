import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAfterFirstPaint } from './useAfterFirstPaint';

// #453: background work (saving today's sheets ahead) starts after the screen has drawn, so it does not compete with the
// screen's own first requests.
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('useAfterFirstPaint', () => {
  it('is false at first and true once the browser is idle', () => {
    vi.useFakeTimers();
    let idle: (() => void) | undefined;
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => { idle = cb; return 1; });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const { result } = renderHook(() => useAfterFirstPaint());
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(50); });
    expect(result.current).toBe(false); // the browser is still busy
    act(() => { idle?.(); });
    expect(result.current).toBe(true);
  });

  it('never waits forever: without an idle moment it goes after a short while', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', () => 1); // never calls back
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const { result } = renderHook(() => useAfterFirstPaint(1000));
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(1500); });
    expect(result.current).toBe(true);
  });

  it('works where there is no requestIdleCallback', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    const { result } = renderHook(() => useAfterFirstPaint(300));
    expect(result.current).toBe(false);
    act(() => { vi.advanceTimersByTime(400); });
    expect(result.current).toBe(true);
  });

  it('starts nothing after it is gone', () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    vi.stubGlobal('requestIdleCallback', () => 7);
    vi.stubGlobal('cancelIdleCallback', cancel);
    const { unmount } = renderHook(() => useAfterFirstPaint());
    unmount();
    expect(cancel).toHaveBeenCalledWith(7);
  });
});
