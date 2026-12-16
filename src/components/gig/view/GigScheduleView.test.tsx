import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import GigScheduleView from './GigScheduleView';

const entry = (id: string, activity_type: string, entry_type: string, start_time: string) =>
  ({ id, gig_id: 'g', activity_type, entry_type, label: null, start_time, end_time: null, act_participant_id: null, notes: null, sort_order: 0 }) as any;

// #501: the entry's type is a small label next to its name, except Other and a label that repeats the name.
describe('GigScheduleView entry types', () => {
  it('labels Prep and Travel entries, not Other or an entry named for its own type', () => {
    render(<GigScheduleView timeZone="America/New_York" entries={[
      entry('a', 'Rehearsal', 'prep', '2026-07-12T14:00:00Z'),
      entry('b', 'Drive to venue', 'travel', '2026-07-12T15:00:00Z'),
      entry('c', 'Load-In', 'load_in', '2026-07-12T16:00:00Z'),
      entry('d', 'Meet & greet', 'other', '2026-07-12T17:00:00Z'),
    ]} />);
    const row = (name: string) => screen.getByText(name, { exact: false }).closest('tr')!;
    expect(within(row('Rehearsal')).getByText('Prep')).toBeInTheDocument();
    expect(within(row('Drive to venue')).getByText('Travel')).toBeInTheDocument();
    expect(within(row('Load-In')).queryByText('Load-in')).not.toBeInTheDocument();
    expect(within(row('Meet & greet')).queryByText('Other')).not.toBeInTheDocument();
  });
});
