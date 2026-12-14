import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import ScanInvoiceTab from './ScanInvoiceTab';
import type { ScanQueue } from './useScanQueue';

vi.mock('../../../services/purchaseScanQueue.service', () => ({
  getQueuedInvoiceFile: vi.fn(async () => new File(['x'], 'r.jpg', { type: 'image/jpeg' })),
}));
// A review form that fails on the invoice marked `boom`, as the real one did on a scan with missing amounts.
vi.mock('../../ReviewScannedDataDialog', () => ({
  default: ({ scannedData }: any) => {
    if (scannedData?.boom) throw new TypeError("Cannot read properties of null (reading 'toFixed')");
    return <div data-testid="purchase-form">form for {scannedData?.vendor}</div>;
  },
}));

const ready = (id: string, file: string, data: Record<string, unknown>) => ({
  id, organization_id: 'org-1', attachment_id: `att-${id}`, file_name: file, status: 'ready',
  scanned_data: data, error: null, created_at: '', updated_at: '', gig_id: null, gigs: null,
});
const queueWith = (items: any[]): ScanQueue => ({
  items, loaded: true, uploading: 0,
  counts: { ready: items.length, scanning: 0, queued: 0, failed: 0 },
  addFiles: vi.fn(), retry: vi.fn(), discard: vi.fn(), saved: vi.fn(),
} as any);

// Hotfix 12-14: a review that fails must not take the page, and the queue, down with it.
describe('ScanInvoiceTab: an invoice whose review fails', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => errorSpy.mockRestore());

  it('shows a message for that invoice and keeps the page, instead of crashing the app', () => {
    render(<ScanInvoiceTab organizationId="org-1" onSaved={vi.fn()} queue={queueWith([ready('q1', 'bad.pdf', { boom: true }), ready('q2', 'ok.pdf', { vendor: 'Acme' })])} />);
    expect(screen.getByRole('alert')).toHaveTextContent("This invoice couldn't be shown");
    expect(screen.getByRole('alert')).toHaveTextContent('bad.pdf');
    expect(screen.getByRole('button', { name: 'Add invoices' })).toBeInTheDocument();
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  });

  it('can move on to the next invoice in the queue', () => {
    render(<ScanInvoiceTab organizationId="org-1" onSaved={vi.fn()} queue={queueWith([ready('q1', 'bad.pdf', { boom: true }), ready('q2', 'ok.pdf', { vendor: 'Acme' })])} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review the next invoice' }));
    expect(screen.getByTestId('purchase-form')).toHaveTextContent('form for Acme');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('can discard it (after asking), taking it off the queue', () => {
    const queue = queueWith([ready('q1', 'bad.pdf', { boom: true }), ready('q2', 'ok.pdf', { vendor: 'Acme' })]);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ScanInvoiceTab organizationId="org-1" onSaved={vi.fn()} queue={queue} />);
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Discard' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('bad.pdf'));
    expect(queue.discard).toHaveBeenCalledWith(expect.objectContaining({ id: 'q1' }));
  });

  it('offers no next invoice when it is the only one, but still the way out', () => {
    render(<ScanInvoiceTab organizationId="org-1" onSaved={vi.fn()} queue={queueWith([ready('q1', 'bad.pdf', { boom: true })])} />);
    expect(screen.queryByRole('button', { name: 'Review the next invoice' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('alert')).getByRole('button', { name: 'Discard' })).toBeInTheDocument();
  });

  it('an invoice that opens fine is not wrapped in anything visible', () => {
    render(<ScanInvoiceTab organizationId="org-1" onSaved={vi.fn()} queue={queueWith([ready('q2', 'ok.pdf', { vendor: 'Acme' })])} />);
    expect(screen.getByTestId('purchase-form')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
