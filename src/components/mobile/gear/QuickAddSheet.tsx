import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../ui/sheet';
import { quickAddEquipmentItem, type QuickAddResult } from '../../../services/gigLooseKit.service';
import { addCategory, getEquipmentCategories } from '../../../services/purchaseCategory.service';
import { useIsOffline } from '../useIsOffline';

interface Props {
  open: boolean;
  organizationId: string;
  /** Only an organization Admin can write categories (a Manager can pick but not add). */
  canAddCategory: boolean;
  onClose: () => void;
  /** What was made, and what was typed (a caller adding the new lot somewhere needs its name and size). */
  onAdded?: (result: QuickAddResult, entered: { name: string; category: string; quantity: number }) => void;
}

/**
 * Quick Add: a name, a category and a quantity make the equipment (or add a lot to an item of the same name). Costs and
 * purchase details come later, on a computer. Online only: it is one database call.
 */
export default function QuickAddSheet({ open, organizationId, canAddCategory, onClose, onAdded }: Props) {
  const offline = useIsOffline();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [categories, setCategories] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void getEquipmentCategories(organizationId).then((list) => { if (live) setCategories(list); });
    return () => { live = false; };
  }, [open, organizationId]);

  const qty = Number(quantity);
  const qtyOk = quantity.trim() !== '' && Number.isInteger(qty) && qty >= 1;
  const canSave = !!name.trim() && !!category && qtyOk && !offline && !saving;
  const shown = categories.filter((c) => c.toLowerCase().includes(search.trim().toLowerCase()));

  const save = async () => {
    setSaving(true);
    try {
      const result = await quickAddEquipmentItem({ organizationId, name, category, quantity: qty });
      toast.success(result.reusedItem ? 'Added to your existing item' : 'Added to your equipment');
      onAdded?.(result, { name: name.replace(/\s+/g, ' ').trim(), category, quantity: qty });
      onClose();
    } catch (err) {
      toast.error((err as Error).message || 'Could not add the equipment');
    } finally {
      setSaving(false);
    }
  };

  const saveCategory = async () => {
    const value = (newCategory ?? '').trim();
    if (!value) return;
    try {
      await addCategory('equipment', organizationId, { name: value, sort_order: categories.length });
      setCategories((prev) => [...prev, value]);
      setCategory(value);
      setNewCategory(null);
    } catch (err) {
      toast.error((err as Error).message || 'Could not add the category');
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" className="max-h-[90dvh] overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <SheetHeader className="p-0">
          <SheetTitle>Quick Add</SheetTitle>
          <SheetDescription>Add equipment now. Add its cost on a computer later.</SheetDescription>
        </SheetHeader>

        <div className="space-y-1">
          <Label htmlFor="quick-add-name">Name</Label>
          <Input id="quick-add-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className="min-h-11" />
        </div>

        <div className="space-y-2">
          <Label htmlFor="quick-add-category-search">Category</Label>
          <Input
            id="quick-add-category-search" aria-label="Search categories" placeholder="Search categories" value={search}
            onChange={(e) => setSearch(e.target.value)} className="min-h-11"
          />
          <div role="listbox" aria-label="Categories" className="max-h-44 overflow-y-auto rounded-md border">
            {shown.map((c) => (
              <button
                key={c} type="button" role="option" aria-selected={category === c}
                onClick={() => setCategory(c)}
                className="flex min-h-11 w-full items-center justify-between px-3 text-left text-sm hover:bg-accent"
              >
                <span>{c}</span>
                {category === c && <Check className="h-4 w-4" aria-hidden="true" />}
              </button>
            ))}
          </div>
          {canAddCategory && (newCategory === null ? (
            <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => setNewCategory('')}>Add new category…</Button>
          ) : (
            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1">
                <Label htmlFor="quick-add-new-category">New category</Label>
                <Input id="quick-add-new-category" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} className="min-h-11" />
              </div>
              <Button type="button" className="min-h-11" onClick={saveCategory} disabled={!newCategory.trim()}>Save category</Button>
            </div>
          ))}
        </div>

        <div className="space-y-1">
          <Label htmlFor="quick-add-quantity">Quantity</Label>
          <Input
            id="quick-add-quantity" type="number" inputMode="numeric" min={1} step={1} value={quantity}
            onChange={(e) => setQuantity(e.target.value)} className="min-h-11"
          />
        </div>

        {offline && <p className="text-sm text-muted-foreground">Quick Add needs a connection.</p>}
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={onClose}>Cancel</Button>
          <Button type="button" className="min-h-11 flex-1" disabled={!canSave} onClick={save}>Add</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
