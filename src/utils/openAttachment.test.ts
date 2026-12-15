import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { toast } from 'sonner';
import { getAttachmentUrl } from '../services/attachment.service';
import { openAttachmentInNewTab } from './openAttachment';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../services/attachment.service', () => ({ getAttachmentUrl: vi.fn() }));

const SIGNED_URL = 'https://example.supabase.co/storage/v1/object/sign/attachments/org-1/inv.pdf?token=t';

describe('openAttachmentInNewTab', () => {
  let tab: { opener: unknown; location: { replace: ReturnType<typeof vi.fn> }; close: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    vi.clearAllMocks();
    tab = { opener: 'x', location: { replace: vi.fn() }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  });
  afterEach(() => vi.restoreAllMocks());

  it('opens the tab inside the click, then sends it to the signed link', async () => {
    vi.mocked(getAttachmentUrl).mockResolvedValue(SIGNED_URL);
    const done = openAttachmentInNewTab('org-1/inv.pdf');
    expect(window.open).toHaveBeenCalledWith('about:blank', '_blank');
    await done;
    expect(getAttachmentUrl).toHaveBeenCalledWith('org-1/inv.pdf');
    expect(tab.opener).toBeNull();
    expect(tab.location.replace).toHaveBeenCalledWith(SIGNED_URL);
  });

  it('says so, closes the blank tab and does not throw when the file cannot be loaded', async () => {
    vi.mocked(getAttachmentUrl).mockRejectedValue(new Error('storage down'));
    await expect(openAttachmentInNewTab('org-1/inv.pdf')).resolves.toBeUndefined();
    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.replace).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Failed to open the original');
  });

  it('falls back to a link click when the popup was blocked', async () => {
    vi.mocked(window.open).mockReturnValue(null);
    vi.mocked(getAttachmentUrl).mockResolvedValue(SIGNED_URL);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await openAttachmentInNewTab('org-1/inv.pdf');
    expect(click).toHaveBeenCalled();
  });
});
