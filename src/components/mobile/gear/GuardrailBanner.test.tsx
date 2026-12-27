import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import GuardrailBanner from './GuardrailBanner';

const gig = (n: number) => ({ gigId: `g${n}`, assignmentId: `a${n}`, title: `Gig ${n}`, start: '2026-12-30T18:00:00Z', end: '2026-12-30T23:00:00Z' });

describe('GuardrailBanner (the live-kit warning)', () => {
  it('says nothing when no upcoming gig uses the kit', () => {
    const { container } = render(<GuardrailBanner gigs={[]} onDuplicateForGig={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('names one gig in the singular', () => {
    render(<GuardrailBanner gigs={[gig(1)]} onDuplicateForGig={vi.fn()} />);
    expect(screen.getByText('Used on 1 upcoming gig. Edits update it.')).toBeInTheDocument();
  });
  it('counts several', () => {
    render(<GuardrailBanner gigs={[gig(1), gig(2), gig(3)]} onDuplicateForGig={vi.fn()} />);
    expect(screen.getByText('Used on 3 upcoming gigs. Edits update all of them.')).toBeInTheDocument();
  });
  it('offers "Duplicate for <gig title>" for each gig, which calls back with that gig', () => {
    const onDuplicateForGig = vi.fn();
    render(<GuardrailBanner gigs={[gig(1), gig(2)]} onDuplicateForGig={onDuplicateForGig} />);
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate for Gig 2' }));
    expect(onDuplicateForGig).toHaveBeenCalledWith(expect.objectContaining({ gigId: 'g2', title: 'Gig 2' }));
  });
  it('is announced to assistive technology', () => {
    render(<GuardrailBanner gigs={[gig(1)]} onDuplicateForGig={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('Used on 1 upcoming gig');
  });
});
