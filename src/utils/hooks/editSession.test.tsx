import { describe, it, expect, vi } from 'vitest';
import { act, render, renderHook } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { combineSaveStates, useEditSession, useReportToEditSession } from './editSession';
import { EditSessionProvider } from './EditSessionProvider';
import type { SaveState } from './useAutoSave';

describe('combineSaveStates', () => {
  it('prefers error, then saving, then saved', () => {
    expect(combineSaveStates([])).toBe('idle');
    expect(combineSaveStates(['idle', 'saved'])).toBe('saved');
    expect(combineSaveStates(['saved', 'saving'])).toBe('saving');
    expect(combineSaveStates(['saving', 'error', 'saved'])).toBe('error');
  });
});

describe('edit session (#12)', () => {
  it('combines the sections and flushes them all', async () => {
    const flushA = vi.fn().mockResolvedValue(undefined);
    const flushB = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useEditSession());

    function Section({ state, flush }: { state: SaveState; flush: () => Promise<void> }) {
      useReportToEditSession(state, flush);
      return null;
    }
    const view = render(
      <EditSessionProvider session={result.current}>
        <Section state="saved" flush={flushA} /><Section state="saving" flush={flushB} />
      </EditSessionProvider>,
    );
    expect(result.current.state).toBe('saving');

    await act(() => result.current.flushAll());
    expect(flushA).toHaveBeenCalled();
    expect(flushB).toHaveBeenCalled();

    view.unmount();
    expect(result.current.state).toBe('idle');
  });

  it('does nothing outside a session', () => {
    function Lone() { useReportToEditSession('saving', async () => {}); useEffect(() => {}, []); return null; }
    expect(() => render(<Lone />)).not.toThrow();
  });
});

// Plan #477: moving to another gig mid-edit waits for the saves, and stays if one failed.
describe('edit session: flushAllSucceeded (#477)', () => {
  function Section({ state, flush }: { state: SaveState; flush: () => Promise<void> }) {
    useReportToEditSession(state, flush);
    return null;
  }

  it('is true when every section saved', async () => {
    const { result } = renderHook(() => useEditSession());
    render(
      <EditSessionProvider session={result.current}>
        <Section state="saved" flush={async () => {}} /><Section state="idle" flush={async () => {}} />
      </EditSessionProvider>,
    );
    await expect(act(() => result.current.flushAllSucceeded())).resolves.toBe(true);
  });

  it('is false when a section ends in error, even though its flush resolved', async () => {
    const { result } = renderHook(() => useEditSession());
    function FailingSection() {
      const [state, setState] = useState<SaveState>('idle');
      useReportToEditSession(state, async () => { flushSync(() => setState('error')); });
      return null;
    }
    render(
      <EditSessionProvider session={result.current}>
        <FailingSection /><Section state="saved" flush={async () => {}} />
      </EditSessionProvider>,
    );
    let ok = true;
    await act(async () => { ok = await result.current.flushAllSucceeded(); });
    expect(ok).toBe(false);
  });

  it('waits for the flushes before answering', async () => {
    const { result } = renderHook(() => useEditSession());
    let finished = false;
    render(
      <EditSessionProvider session={result.current}>
        <Section state="saving" flush={() => new Promise<void>((r) => setTimeout(() => { finished = true; r(); }, 20))} />
      </EditSessionProvider>,
    );
    await act(async () => { await result.current.flushAllSucceeded(); });
    expect(finished).toBe(true);
  });
});

