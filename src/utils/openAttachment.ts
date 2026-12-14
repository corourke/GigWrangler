import { toast } from 'sonner';
import { getAttachmentUrl } from '../services/attachment.service';

/**
 * Opens a stored file in a new tab through its signed link. The tab is opened inside the
 * click (so the browser allows it) and sent to the link once that's ready. Never throws:
 * a file that can't be loaded is reported and the blank tab closed.
 */
export async function openAttachmentInNewTab(filePath: string): Promise<void> {
  const tab = window.open('about:blank', '_blank');
  try {
    const url = await getAttachmentUrl(filePath);
    if (tab) {
      tab.opener = null;
      tab.location.replace(url);
    } else {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  } catch (err) {
    tab?.close();
    console.error('Error opening the original:', err);
    toast.error('Failed to open the original');
  }
}
