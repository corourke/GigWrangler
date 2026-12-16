import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FormProvider, useForm } from 'react-hook-form';
import { WhenAndScheduleCard } from './GigEditParts';

vi.mock('../GigScheduleEditor', () => ({ default: () => <div>schedule editor</div> }));
vi.mock('../basicInfo/GigBasicInfoFields', () => ({ GigWhenFields: () => <div>when fields</div>, GigNotesField: () => null }));
vi.mock('../../AttachmentManager', () => ({ default: () => null }));

function Wrapper() {
  const form = useForm({ defaultValues: { timezone: 'America/New_York' } as any });
  return <FormProvider {...form}><WhenAndScheduleCard gigId="g" gigStart="2026-07-12T16:00:00Z" actParticipants={[]} /></FormProvider>;
}

// #503: the card's hint says what stretches the gig, and that Prep doesn't.
describe('WhenAndScheduleCard hint', () => {
  it('says a time outside the gig moves it, except a Prep entry or an all-day gig', () => {
    render(<Wrapper />);
    expect(screen.getByText(/A schedule time outside the gig moves its start or end to include it/)).toHaveTextContent(
      'A schedule time outside the gig moves its start or end to include it, except for a Prep entry (and for all-day gigs).',
    );
  });
});
