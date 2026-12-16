import { describe, it, expect } from 'vitest';
import { scheduleByDay } from './scheduleDays';

const at = (id: string, start_time: string) => ({ id, start_time });
const NY = 'America/New_York';

describe('scheduleByDay', () => {
  it('gives no headings when everything is on one day', () => {
    const { rows, days } = scheduleByDay([at('a', '2026-07-12T16:00:00Z'), at('b', '2026-07-12T20:00:00Z')], NY);
    expect(days).toHaveLength(1);
    expect(rows.map((r) => r.dayHeading)).toEqual([null, null]);
  });

  it('heads each new day, in time order, once the schedule spans several', () => {
    const { rows, days } = scheduleByDay(
      [at('show', '2026-07-12T23:00:00Z'), at('travel', '2026-07-10T13:00:00Z'), at('load', '2026-07-12T16:00:00Z')],
      NY,
    );
    expect(rows.map((r) => r.entry.id)).toEqual(['travel', 'load', 'show']);
    expect(rows.map((r) => r.dayHeading)).toEqual(['Fri, Jul 10', 'Sun, Jul 12', null]);
    expect(days).toEqual(['Fri, Jul 10', 'Sun, Jul 12']);
  });

  it('reads the day in the gig time zone', () => {
    // 02:00 UTC on the 13th is still the 12th in New York.
    const { rows } = scheduleByDay([at('a', '2026-07-12T20:00:00Z'), at('b', '2026-07-13T02:00:00Z')], NY);
    expect(rows.map((r) => r.dayHeading)).toEqual([null, null]);
  });
});
