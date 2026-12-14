import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import ScanInvoiceTab from './ScanInvoiceTab';
import type { ScanQueue } from './useScanQueue';
import { openAttachmentInNewTab } from '../../../utils/openAttachment';

vi.mock('../../../services/purchaseScanQueue.service', () => ({
  getQueuedInvoiceFile: vi.fn(async () => new File(['x'], 'r.jpg', { type: 'image/jpeg' })),
}));
vi.mock('../../../utils/openAttachment', () => ({ openAttachmentInNewTab: vi.fn(async () => undefined) }));
vi.mock('../../ReviewScannedDataDialog', () => ({ default: () => <div data-testid="purchase-form" /> }));

const item = (id: string, file: string, status: string, path: string | null = `org-1/${id}.pdf`) => ({
  id, organization_id: 'org-1', attachment_id: `att-${id}`, file_name: file, status,
  scanned_data: status === 'ready' ? { vendor: 'Acme' } : null, error: status === 'failed' ? 'No text found' : null,
  created_at: '', updated_at: '', gig_id: null, gigs: null, attachments: path ? { file_path: path } : null,
});
const queueWith = (items: any[]): ScanQueue => ({
  items, loaded: true, uploading: 0,
  counts: { ready: items.filter((i) => i.status === 'ready').length, scanning: 0, queued: 0, failed: items.filter((i) => i.status === 'failed').length },
  addFiles: vi.fn(), retry: vi.fn(), discard: vi.fn(), saved: vi.fn(),
} as any);

// 12-14: open the uploaded document next to what was read from it.
describe('ScanInvoiceTab: View original', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is beside "Reviewing <file>" and opens that file', () => {
    render(<ScanInvoiceTab organizationId="org-1" onSaved={vi.fn()} queue={queueWith([item('q1', 'a.pdf', 'ready')])} />);
    fireEvent.click(screen.getByRole('button', { name: 'View original a.pdf' }));
    expect(openAttachmentInNewTab).toHaveBeenCalledWith('org-1/q1.pdf');
  });

  it('is on every row of the queue, failed scans included', () => {
    render(<ScanInvoiceTab organizationId="org-1" onSaved={vi.fn()} queue={queueWith([item('q1', 'a.pdf', 'ready'), item('q2', 'bad.pdf', 'failed')])} />);
    fireEvent.click(screen.getByRole('button', { name: /Queue:/ }));
    const list = within(screen.getByLabelText('Scan queue'));
    fireEvent.click(list.getByRole('button', { name: 'View original bad.pdf' }));
    expect(openAttachmentInNewTab).toHaveBeenCalledWith('org-1/q2.pdf');
    expect(list.getByRole('button', { name: 'View original a.pdf' })).toBeInTheDocument();
  });

  it('is on a failed scan when nothing is ready to review', () => {
    render(<ScanInvoiceTab organizationId="org-1" onSaved={vi.fn()} queue={queueWith([item('q2', 'bad.pdf', 'failed')])} />);
    fireEvent.click(screen.getByRole('button', { name: 'View original bad.pdf' }));
    expect(openAttachmentInNewTab).toHaveBeenCalledWith('org-1/q2.pdf');
  });

  it('is not offered for a row with no stored file', () => {
    render(<ScanInvoiceTab organizationId="org-1" onSaved={vi.fn()} queue={queueWith([item('q2', 'gone.pdf', 'failed', null)])} />);
    expect(screen.queryByRole('button', { name: /View original/ })).not.toBeInTheDocument();
  });
});
