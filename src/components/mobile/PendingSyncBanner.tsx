import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { offlineSyncService, OUTBOX_CHANGED_EVENT, OUTBOX_SYNCED_EVENT } from '../../services/mobile/offlineSync.service';
import { plural } from '../../utils/plural';

/** A change that has waited this long is worth saying so: the usual few seconds after a scan are not. */
const WAITING_TOO_LONG_MS = 2 * 60_000;

interface Props { onReview: () => void }

/**
 * One line under the mobile header when changes on this phone have not reached the server (couldn't send, waiting a few minutes,
 * or queued by another account), with a way into Pending scans. Says nothing otherwise.
 */
export default function PendingSyncBanner({ onReview }: Props) {
  const [text, setText] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const { changes } = await offlineSyncService.reviewChanges();
      const now = Date.now();
      const failed = changes.filter((c) => c.state === 'failed').length;
      const slow = changes.filter((c) => c.state === 'waiting' && now - c.item.timestamp >= WAITING_TOO_LONG_MS).length;
      const other = changes.filter((c) => c.state === 'other-account').length;
      setText(failed > 0 ? `${plural(failed, 'change')} couldn't send`
        : slow > 0 ? `${plural(slow, 'change')} waiting to send`
          : other > 0 ? `${plural(other, 'change')} on this phone ${other === 1 ? 'is' : 'are'} from another account`
            : null);
    } catch {
      setText(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    for (const name of [OUTBOX_SYNCED_EVENT, OUTBOX_CHANGED_EVENT, 'online']) window.addEventListener(name, refresh);
    return () => {
      window.clearInterval(timer);
      for (const name of [OUTBOX_SYNCED_EVENT, OUTBOX_CHANGED_EVENT, 'online']) window.removeEventListener(name, refresh);
    };
  }, [refresh]);

  if (!text) return null;
  return (
    <div role="status" className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900">
      <span className="flex items-center gap-1.5 min-w-0"><AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden /><span className="truncate">{text}</span></span>
      <button type="button" className="shrink-0 font-semibold underline" onClick={onReview}>Review</button>
    </div>
  );
}
