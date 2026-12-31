import { getPackingListReport } from './inventoryManagement.service';
import { summarizeKitPacking, type KitPackingSummary } from '../utils/packingSummary';

/** A kit's pieces at a gig, counted by that gig's packing list (as the kit list counts them). Undefined when it can't be read. */
export async function getKitPackingAtGig(organizationId: string, gigId: string, kitId: string): Promise<KitPackingSummary | undefined> {
  try {
    return summarizeKitPacking(await getPackingListReport(organizationId, gigId)).get(kitId);
  } catch {
    return undefined;
  }
}
