import { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderWithQuery as render } from '../../../test/renderWithQuery';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { WhenAndScheduleCard } from './GigEditParts';
import { getGigScheduleEntries } from '../../../services/gigSchedule.service';

vi.mock('../../../services/gigSchedule.service', () => ({
  getGigScheduleEntries: vi.fn(),
  updateGigScheduleEntries: vi.fn().mockResolvedValue({ ids: [] }),
}));
vi.mock('../../../services/gig.service', () => ({ getGigParticipants: vi.fn().mockResolvedValue([]) }));
vi.mock('../basicInfo/GigBasicInfoFields', () => ({ GigWhenFields: () => null, GigNotesField: () => null }));
vi.mock('../../AttachmentManager', () => ({ default: () => null }));

const NY = 'America/New_York';
const captured: { getStart: () => Date | undefined } = { getStart: () => undefined };

function Harness() {
  const form = useForm({
    defaultValues: {
      timezone: NY, all_day: false,
      start_time: new Date('2026-07-12T16:00:00Z'), end_time: new Date('2026-07-13T02:00:00Z'),
    } as any,
  });
  useEffect(() => { captured.getStart = () => form.getValues('start_time'); }, [form]);
  return <FormProvider {...form}><WhenAndScheduleCard gigId="g" gigStart="2026-07-12T16:00:00Z" actParticipants={[]} /></FormProvider>;
}

const rows = async () => (await screen.findAllByRole('row')).slice(1);
const cell = (row: HTMLElement, label: string) => within(row).getByLabelText(label) as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getGigScheduleEntries).mockResolvedValue([
    { id: 'e1', gig_id: 'g', activity_type: 'Load-In', entry_type: 'load_in', label: null, start_time: '2026-07-12T16:00:00Z', end_time: null, act_participant_id: null, notes: null, sort_order: 0 },
  ] as any);
});

// Travel-entry bug: a NEW Travel entry on a day before the gig's start should stretch the gig's start on the first save.
describe('a new Travel entry before the gig widens the gig (add vs edit)', () => {
  it('add path: a new row set to Travel, on an earlier day, with a start time', async () => {
    render(<Harness />);
    await rows();
    fireEvent.click(screen.getByRole('button', { name: /add custom item/i }));
    const row = (await rows())[1];
    act(() => { fireEvent.change(within(row).getByLabelText('Type'), { target: { value: 'travel' } }); });
    act(() => { fireEvent.change(cell(row, 'Item'), { target: { value: 'Travel' } }); });
    act(() => { fireEvent.change(cell(row, 'Date'), { target: { value: '2026-07-10' } }); });
    act(() => { fireEvent.change(cell(row, 'Start'), { target: { value: '09:00' } }); });
    expect(captured.getStart()!.toISOString()).toBe('2026-07-10T13:00:00.000Z');
  });

  it('add path, time before date', async () => {
    render(<Harness />);
    await rows();
    fireEvent.click(screen.getByRole('button', { name: /add custom item/i }));
    const row = (await rows())[1];
    act(() => { fireEvent.change(cell(row, 'Start'), { target: { value: '09:00' } }); });
    act(() => { fireEvent.change(cell(row, 'Date'), { target: { value: '2026-07-10' } }); });
    act(() => { fireEvent.change(within(row).getByLabelText('Type'), { target: { value: 'travel' } }); });
    expect(captured.getStart()!.toISOString()).toBe('2026-07-10T13:00:00.000Z');
  });
});
