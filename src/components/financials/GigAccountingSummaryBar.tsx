import { useMemo } from 'react';
import { Card } from '../ui/card';
import { GigAccountingSummary } from '../../utils/supabase/types';
import { owedToYou } from '../../utils/gigAccountingSections';

interface GigAccountingSummaryBarProps {
  summaries: GigAccountingSummary[];
}

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value);

interface MetricCardProps {
  label: string;
  value: number;
  valueClassName?: string;
}

function MetricCard({ label, value, valueClassName }: MetricCardProps) {
  return (
    <Card className="flex-1 min-w-[140px] p-4 flex flex-col gap-1">
      <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">{label}</p>
      <p className={`text-xl font-semibold ${valueClassName ?? 'text-foreground'}`}>{formatCurrency(value)}</p>
    </Card>
  );
}

export default function GigAccountingSummaryBar({ summaries }: GigAccountingSummaryBarProps) {
  const totals = useMemo(() => {
    let contractAmount = 0;
    let received = 0;
    let outstandingRevenue = 0;
    let totalCosts = 0;
    let paymentsToMake = 0;
    let profit = 0;

    for (const s of summaries) {
      if (s.gigStatus === 'Cancelled') {
        // A cancelled gig counts only money that moved (a kept fee, a deposit): its unpaid contract and
        // expected costs are gone. Its row in the list still shows its own figures.
        contractAmount += s.received;
        received += s.received;
        totalCosts += s.actualCosts;
        profit += s.received - s.actualCosts;
        continue;
      }
      contractAmount += s.contractAmount;
      received += s.received;
      outstandingRevenue += owedToYou(s);
      totalCosts += s.totalCosts;
      paymentsToMake += s.paymentsToMake;
      profit += s.profit;
    }

    return { contractAmount, received, outstandingRevenue, totalCosts, paymentsToMake, profit };
  }, [summaries]);

  const hasCancelled = summaries.some((s) => s.gigStatus === 'Cancelled');

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-3">
        <MetricCard label="Booked" value={totals.contractAmount} />
        <MetricCard label="Received" value={totals.received} />
        <MetricCard
          label="Owed to you"
          value={totals.outstandingRevenue}
          valueClassName={totals.outstandingRevenue > 0 ? 'text-amber-600' : 'text-green-600'}
        />
        <MetricCard label="Costs" value={totals.totalCosts} />
        <MetricCard
          label="You owe"
          value={totals.paymentsToMake}
          valueClassName={totals.paymentsToMake > 0 ? 'text-red-600' : 'text-green-600'}
        />
        <MetricCard
          label="Net"
          value={totals.profit}
          valueClassName={totals.profit >= 0 ? 'text-green-600' : 'text-red-600'}
        />
      </div>
      {hasCancelled && (
        <p className="text-xs text-muted-foreground">Cancelled gigs count only money received or paid.</p>
      )}
    </div>
  );
}
