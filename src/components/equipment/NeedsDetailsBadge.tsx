import { Badge } from '../ui/badge';

/** Equipment added from the phone: its cost and purchase come next. It clears when a cost is saved or a purchase is linked. */
export default function NeedsDetailsBadge() {
  return (
    <Badge
      variant="outline"
      className="border-amber-300 bg-amber-50 font-medium text-amber-900"
      title="Added from the phone. Enter its cost to clear this."
    >
      Needs details
    </Badge>
  );
}
