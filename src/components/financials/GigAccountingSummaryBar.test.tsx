import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import GigAccountingSummaryBar from './GigAccountingSummaryBar';
import type { GigAccountingSummary } from '../../utils/supabase/types';

const gig = (overrides: Partial<GigAccountingSummary>): GigAccountingSummary => ({
  gigId: 'g', gigTitle: 'Gig', gigStatus: 'Completed', gigStart: '2026-09-01T02:00:00Z', gigEnd: '2026-09-01T06:00:00Z',
  contractAmount: 0, received: 0, outstandingRevenue: 0, dueRevenue: 0,
  actualCosts: 0, expectedStaffCosts: 0, expectedSubContractCosts: 0, totalCosts: 0,
  paymentsToMake: 0, paymentsDue: 0, profit: 0, margin: 0, paymentHealth: 'all-clear',
  moneyInBadge: { label: 'Payment due', tone: 'attention' },
  ...overrides,
});

const card = (label: string) => screen.getByText(label).parentElement!;

describe('GigAccountingSummaryBar (Cameron, 10-08)', () => {
  const gigs = [
    gig({ gigId: 'played', gigStatus: 'Completed', contractAmount: 5000, received: 3000, outstandingRevenue: 2000 }),
    gig({ gigId: 'settled', gigStatus: 'Settled', contractAmount: 1000, received: 900, outstandingRevenue: 100 }),
    gig({ gigId: 'upcoming', gigStatus: 'Booked', contractAmount: 4000, received: 1000, outstandingRevenue: 3000 }),
  ];

  it('labels committed money in "Booked"', () => {
    render(<GigAccountingSummaryBar summaries={gigs} />);
    expect(screen.queryByText('Expected')).not.toBeInTheDocument();
    expect(card('Booked')).toHaveTextContent('$10,000');
  });

  it('counts "Owed to you" only on completed gigs, not ones that haven\'t happened yet', () => {
    render(<GigAccountingSummaryBar summaries={gigs} />);
    expect(card('Owed to you')).toHaveTextContent('$2,100');
  });

  describe('a cancelled gig counts only money that actually moved', () => {
    const cancelled = gig({
      gigId: 'cancelled', gigStatus: 'Cancelled', contractAmount: 5000, received: 800, outstandingRevenue: 4200, dueRevenue: 4200,
      totalCosts: 1500, actualCosts: 300, paymentsToMake: 1200, paymentsDue: 1200, profit: 3500,
    });
    const played = gig({ gigId: 'played', gigStatus: 'Completed', contractAmount: 2000, received: 2000, totalCosts: 500, actualCosts: 500, profit: 1500 });

    it('Booked is what was received, Costs what was paid, and Net the difference', () => {
      render(<GigAccountingSummaryBar summaries={[played, cancelled]} />);
      expect(card('Booked')).toHaveTextContent('$2,800');
      expect(card('Received')).toHaveTextContent('$2,800');
      expect(card('Costs')).toHaveTextContent('$800');
      expect(card('Net')).toHaveTextContent('$2,000');
    });

    it('owes nothing either way on it', () => {
      render(<GigAccountingSummaryBar summaries={[cancelled]} />);
      expect(card('Owed to you')).toHaveTextContent('$0');
      expect(card('You owe')).toHaveTextContent('$0');
    });

    it('a cancelled gig where nothing moved adds nothing', () => {
      render(<GigAccountingSummaryBar summaries={[played, gig({ gigId: 'none', gigStatus: 'Cancelled', contractAmount: 3000, outstandingRevenue: 3000, totalCosts: 900, paymentsToMake: 900, profit: 2100 })]} />);
      expect(card('Booked')).toHaveTextContent('$2,000');
      expect(card('Costs')).toHaveTextContent('$500');
      expect(card('Net')).toHaveTextContent('$1,500');
    });

    it('says so when a cancelled gig is in the list, and not otherwise', () => {
      const { rerender } = render(<GigAccountingSummaryBar summaries={[played, cancelled]} />);
      expect(screen.getByText('Cancelled gigs count only money received or paid.')).toBeInTheDocument();
      rerender(<GigAccountingSummaryBar summaries={[played]} />);
      expect(screen.queryByText('Cancelled gigs count only money received or paid.')).not.toBeInTheDocument();
    });
  });
});
