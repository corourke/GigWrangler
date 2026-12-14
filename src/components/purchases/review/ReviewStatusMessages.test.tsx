import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ReviewStatusMessages } from './ReviewStatusMessages';

const props = {
  missingTotal: false, hasMismatch: false, linesTotal: 0, invoiceTotal: 0, diff: 0, onUseLinesTotal: vi.fn(),
  undecided: 0, noPeriod: 0, noUnits: 0, noEquipCategory: 0, noAmounts: false, noDate: false,
};

// Hotfix 12-14: a total the scan did not find must never reach `.toFixed` as null.
describe('ReviewStatusMessages with amounts that are not there', () => {
  it('does not crash on a null invoice total or lines total', () => {
    expect(() => render(<ReviewStatusMessages {...props} invoiceTotal={null as any} linesTotal={null as any} diff={NaN} />)).not.toThrow();
    expect(document.body).not.toHaveTextContent(/NaN|null/);
  });

  it('says no amounts were found, and what to enter', () => {
    render(<ReviewStatusMessages {...props} noAmounts />);
    expect(screen.getByRole('status')).toHaveTextContent("No amounts were found on this invoice. Enter the invoice total and each line's price.");
  });

  it('says nothing about amounts when they were found', () => {
    render(<ReviewStatusMessages {...props} />);
    expect(screen.queryByText(/No amounts were found/)).not.toBeInTheDocument();
  });

  it('mentions the date in that notice when the date is missing too', () => {
    render(<ReviewStatusMessages {...props} noAmounts noDate />);
    expect(screen.getByRole('status')).toHaveTextContent("No amounts or date were found on this invoice. Enter the invoice date, the invoice total and each line's price.");
  });

  it('says nothing about amounts when only the date is missing (its message is by the field)', () => {
    render(<ReviewStatusMessages {...props} noDate />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
