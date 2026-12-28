import { useMemo, useState } from 'react';
import { Container, Boxes, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { useKitListData } from '../../kit/useKitListData';
import QuickAddSheet from './QuickAddSheet';
import type { Organization, UserRole } from '../../../utils/supabase/types';

interface Props {
  organization: Organization;
  userRole?: UserRole;
  onOpenKit: (kitId: string) => void;
  onNewKit: () => void;
}

/** The phone's Gear tab (Admin and Manager): the organization's saved kits, with + New Kit, Duplicate and + Quick Add Item. */
export default function MobileGearHome({ organization, userRole, onOpenKit, onNewKit }: Props) {
  const { kits, isLoading, error, reload, duplicateKit } = useKitListData(organization.id);
  const [search, setSearch] = useState('');
  const [quickAdd, setQuickAdd] = useState(false);
  const [duplicating, setDuplicating] = useState<string | null>(null);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return kits;
    return kits.filter((k: any) => `${k.name ?? ''} ${k.category ?? ''}`.toLowerCase().includes(q));
  }, [kits, search]);

  const duplicate = async (id: string) => {
    setDuplicating(id);
    try {
      const copy = await duplicateKit(id);
      toast.success('Kit duplicated');
      onOpenKit(copy.id);
    } catch (err) {
      toast.error((err as Error).message || 'Could not duplicate the kit');
    } finally {
      setDuplicating(null);
    }
  };

  let body;
  if (isLoading) {
    body = <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  } else if (error) {
    body = (
      <div className="space-y-2 p-4">
        <p className="text-sm">Couldn't load kits. Try again.</p>
        <Button type="button" variant="outline" className="min-h-11" onClick={reload}>Retry</Button>
      </div>
    );
  } else if (kits.length === 0) {
    body = <p className="p-4 text-sm text-muted-foreground">No kits yet. Create your first kit.</p>;
  } else if (shown.length === 0) {
    body = <p className="p-4 text-sm text-muted-foreground">No kits match “{search}”.</p>;
  } else {
    body = (
      <ul className="divide-y">
        {shown.map((k: any) => (
          <li key={k.id} className="flex items-stretch">
            <button
              type="button" aria-label={`Open ${k.name}`} onClick={() => onOpenKit(k.id)}
              className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left"
            >
              {k.is_container ? <Container className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" /> : <Boxes className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <span className="min-w-0">
                <span className="block truncate font-medium">{k.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[k.category, k.is_container ? 'Container' : null].filter(Boolean).join(' • ')}
                </span>
              </span>
            </button>
            <button
              type="button" aria-label={`Duplicate ${k.name}`} disabled={duplicating === k.id} onClick={() => void duplicate(k.id)}
              className="flex min-h-14 w-12 items-center justify-center text-muted-foreground disabled:opacity-50"
            >
              <Copy className="h-5 w-5" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col">
      <div className="space-y-3 p-4">
        <h1 className="text-lg font-semibold">Gear</h1>
        <div className="flex gap-2">
          <Button type="button" className="min-h-11 flex-1" onClick={onNewKit}>+ New Kit</Button>
          <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={() => setQuickAdd(true)}>+ Quick Add Item</Button>
        </div>
        <div className="space-y-1">
          <Label htmlFor="gear-search" className="sr-only">Search kits</Label>
          <Input id="gear-search" type="search" aria-label="Search kits" placeholder="Search kits" value={search} onChange={(e) => setSearch(e.target.value)} className="min-h-11" />
        </div>
      </div>
      {body}
      <QuickAddSheet open={quickAdd} organizationId={organization.id} canAddCategory={userRole === 'Admin'} onClose={() => setQuickAdd(false)} />
    </div>
  );
}
