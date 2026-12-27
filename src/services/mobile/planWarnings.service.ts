import { getKitsFlattenedSummary } from '../kit.service';
import { getKitNesting } from '../kitNesting.service';
import { kitAdditionWarnings, recordAdditionWarnings } from '../../utils/gigPlanWarnings';

// What is worth a second look when adding to a gig's plan from the phone (Edit List). Online only, and never a gate: offline, or
// if a read fails, there is simply nothing to say.

interface Ref { id: string; name: string }

export async function loadKitWarnings(organizationId: string, kit: Ref, planned: readonly Ref[]): Promise<string[]> {
  if (!navigator.onLine || planned.length === 0) return [];
  try {
    const [nesting, summaries] = await Promise.all([
      getKitNesting(organizationId),
      getKitsFlattenedSummary([kit.id, ...planned.map((p) => p.id)]),
    ]);
    return kitAdditionWarnings({ kit, planned, links: nesting.links, summaries });
  } catch (err) {
    console.error('Error checking the kit against the plan:', err);
    return [];
  }
}

export async function loadRecordWarnings(record: Ref, planned: readonly Ref[]): Promise<string[]> {
  if (!navigator.onLine || planned.length === 0) return [];
  try {
    const summaries = await getKitsFlattenedSummary(planned.map((p) => p.id));
    return recordAdditionWarnings({ record, planned, summaries });
  } catch (err) {
    console.error('Error checking the item against the plan:', err);
    return [];
  }
}
