import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderWithQuery as render } from '../../../test/renderWithQuery';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { GigEditForm, WhenAndScheduleCard } from './GigEditParts';
import { getGigScheduleEntries } from '../../../services/gigSchedule.service';
import { updateGig, getGig } from '../../../services/gig.service';

vi.mock('../../../services/gigSchedule.service', () => ({
  getGigScheduleEntries: vi.fn(),
  updateGigScheduleEntries: vi.fn().mockResolvedValue({ ids: [] }),
}));
vi.mock('../../../services/gig.service', () => ({
  getGigParticipants: vi.fn().mockResolvedValue([]),
  getGig: vi.fn(),
  updateGig: vi.fn().mockResolvedValue({}),
}));
vi.mock('../basicInfo/GigBasicInfoFields', () => ({ GigWhenFields: () => null, GigNotesField: () => null }));
vi.mock('../../AttachmentManager', () => ({ default: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Jan 1 2027 4:00 PM to 11:30 PM Los Angeles, not all-day.
const GIG = {
  id: 'g', title: 'Kickoff', status: 'Confirmed', tags: [], notes: '', timezone: 'America/Los_Angeles',
  start: '2027-01-02T00:00:00Z', end: '2027-01-02T07:30:00Z', all_day: false,
};
const rows = async () => (await screen.findAllByRole('row')).slice(1);
const cell = (row: HTMLElement, label: string) => within(row).getByLabelText(label) as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getGig).mockResolvedValue(GIG as any);
  vi.mocked(getGigScheduleEntries).mockResolvedValue(
    ['Load-In', 'Soundcheck', 'Doors', 'Set', 'Load-Out'].map((a, i) => ({
      id: `e${i}`, gig_id: 'g', activity_type: a, entry_type: 'other', label: null, act_participant_id: null, notes: null, sort_order: i,
      start_time: `2027-01-02T0${i}:00:00Z`, end_time: null,
    })) as any);
});

// The travel-entry bug: a new Travel entry on an earlier day stretched the form's start, but the SAVED gig start stayed.
describe('a new Travel entry before the gig: the autosave carries the new start', () => {
  it('saves the stretched start on the first save', async () => {
    render(<GigEditForm gigId="g" gig={GIG as any}><WhenAndScheduleCard gigId="g" gigStart={GIG.start} actParticipants={[]} /></GigEditForm>);
    await rows();
    fireEvent.click(screen.getByRole('button', { name: /add custom item/i }));
    const row = (await rows()).at(-1)!;
    act(() => { fireEvent.change(cell(row, 'Date'), { target: { value: '2026-12-19' } }); });
    act(() => { fireEvent.change(cell(row, 'Item'), { target: { value: 'Travel' } }); });
    act(() => { fireEvent.change(within(row).getByLabelText('Type'), { target: { value: 'travel' } }); });
    act(() => { fireEvent.change(cell(row, 'Start'), { target: { value: '15:00' } }); });
    act(() => { fireEvent.change(cell(row, 'End'), { target: { value: '17:00' } }); });
    await waitFor(() => expect(updateGig).toHaveBeenCalled(), { timeout: 5000 });
    expect(vi.mocked(updateGig).mock.calls.at(-1)![1]).toMatchObject({ start: '2026-12-19T23:00:00.000Z' });
  }, 10000);
});
