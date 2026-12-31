import { openDB, DBSchema, IDBPDatabase } from 'idb';

export interface OutboxItem {
  id?: number;
  type: 'INVENTORY_SCAN' | 'INVENTORY_CLEAR' | 'INVENTORY_NOTE_UPDATE' | 'ASSET_STATUS_UPDATE'
    | 'MAINTENANCE_SEND' | 'MAINTENANCE_RETURN' | 'MAINTENANCE_UPDATE' | 'BIO_ENROLL' | 'STAFF_ASSIGNMENT_UPDATE'
    | 'KIT_ASSIGNMENT_ADD' | 'KIT_ASSIGNMENT_REMOVE' | 'RECEIPT_UPLOAD' | 'CREW_ARRIVAL'
    | 'GIG_KIT_PLAN_ADD' | 'GIG_KIT_PLAN_REMOVE' | 'GIG_LOOSE_LINE_SET' | 'GIG_LOOSE_LINE_REMOVE';
  payload: any;
  timestamp: number;
  attempts: number;
  /** Who queued it. Older items don't have it; their payload's scanned_by or assigned_by stands in. */
  actor_id?: string;
  /** Gave up after the last retry; kept so the count of changes that couldn't sync stays right. */
  failed?: boolean;
  /** Why the last try failed: the database's error code and message, or what went wrong reaching it. For the Pending scans screen. */
  last_error?: string;
  last_attempt_at?: number;
  /** After a failed request (no connection, a timeout) the change waits until then: longer each time. Doesn't count toward the five tries. */
  next_attempt_at?: number;
  transport_failures?: number;
  /**
   * Changes that must go in order (a gig's plan: `gig:<id>`). When one fails, the later ones of its group wait for the
   * next pass. A change with no group is sent on its own, as before.
   */
  group?: string;
}

interface GigWranglerDB extends DBSchema {
  held_scans: {
    key: string;
    value: HeldScan;
  };
  gigs: {
    key: string;
    value: any;
    indexes: { 'by-date': string };
  };
  packing_lists: {
    key: string;
    value: any;
  };
  outbox: {
    key: number;
    value: OutboxItem;
    indexes: { 'by-timestamp': number };
  };
  staff_assignments: {
    key: string;
    value: any;
  };
  org_index: {
    key: string;
    value: any;
  };
  /** The day-of-show sheet saved for offline use, one per gig (§3e). */
  day_of_show: {
    key: string;
    value: { gig_id: string; saved_at: number; [field: string]: any };
  };
  /** A gig's documents (stage plots, input lists) saved with its day-of-show sheet, by attachment id. */
  day_of_show_files: {
    key: string;
    value: DayOfShowFile;
    indexes: { 'by-gig': string };
  };
}

export interface DayOfShowFile {
  /** The attachment's id. */
  id: string;
  gig_id: string;
  file_name: string;
  type: string;
  size: number;
  blob: Blob;
  saved_at: number;
}

/** A scan held as not synced, parked outside the cached data so clearing that never loses it (#623). */
export interface HeldScan { key: string; gig_id: string; reason: string; row: any; outbox_id?: number }

/** One key per scan: its client id, else the fields that identify it. */
export const heldKey = (row: any) =>
  `${row.gig_id}|${row.client_id ?? `${row.kit_id ?? ''}|${row.asset_id ?? ''}|${row.status ?? ''}|${row.scanned_at ?? ''}`}`;

const DB_NAME = 'gig-manager-mobile';
const DB_VERSION = 7;

let dbPromise: Promise<IDBPDatabase<GigWranglerDB>>;

export const getDB = () => {
  if (!dbPromise) {
    dbPromise = openDB<GigWranglerDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, transaction) {
        if (oldVersion < 1) {
          const gigStore = db.createObjectStore('gigs', { keyPath: 'id' });
          gigStore.createIndex('by-date', 'start');
          db.createObjectStore('packing_lists', { keyPath: 'gig_id' });
          const outboxStore = db.createObjectStore('outbox', {
            keyPath: 'id',
            autoIncrement: true,
          });
          outboxStore.createIndex('by-timestamp', 'timestamp');
        }
        if (oldVersion < 2 && transaction) {
          const hasGigStore = Array.from(transaction.objectStoreNames).includes('gigs');
          if (hasGigStore) {
            const gigStore = transaction.objectStore('gigs');
            if (gigStore.indexNames.contains('by-date')) {
              gigStore.deleteIndex('by-date');
            }
            gigStore.createIndex('by-date', 'start');
          }
        }
        if (oldVersion < 3) {
          db.createObjectStore('staff_assignments', { keyPath: 'assignment.id' });
        }
        if (oldVersion < 4) {
          // The organization's kits and equipment, for scanning or adding anything it owns (#185).
          db.createObjectStore('org_index', { keyPath: 'org_id' });
        }
        if (oldVersion < 5) {
          // The day-of-show sheet, for a venue with poor signal (§3e).
          db.createObjectStore('day_of_show', { keyPath: 'gig_id' });
        }
        if (oldVersion < 6) {
          // Its documents, within size limits (dayOfShowFiles.service).
          db.createObjectStore('day_of_show_files', { keyPath: 'id' }).createIndex('by-gig', 'gig_id');
        }
        if (oldVersion < 7) {
          // Scans held as not synced: kept apart from the cached data, which is cleared at sign-out (#623).
          db.createObjectStore('held_scans', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
};

export const idbStore = {
  async putGig(gig: any) {
    const db = await getDB();
    return db.put('gigs', gig);
  },
  async putGigs(gigs: any[]) {
    const db = await getDB();
    const tx = db.transaction('gigs', 'readwrite');
    await Promise.all([...gigs.map(gig => tx.store.put(gig)), tx.done]);
  },
  async getGigs() {
    const db = await getDB();
    return db.getAllFromIndex('gigs', 'by-date');
  },
  async clearGigs() {
    const db = await getDB();
    return db.clear('gigs');
  },

  async putPackingList(gigId: string, data: any) {
    const db = await getDB();
    return db.put('packing_lists', { gig_id: gigId, ...data });
  },
  async getPackingList(gigId: string) {
    const db = await getDB();
    return db.get('packing_lists', gigId);
  },
  /** Every gig's packing list kept on this phone (the Pending scans screen reads the scans held as not synced from them). */
  async getAllPackingLists() {
    const db = await getDB();
    return db.getAll('packing_lists');
  },

  async addToOutbox(item: Omit<OutboxItem, 'id' | 'timestamp' | 'attempts' | 'failed'> & { actor_id: string }) {
    const db = await getDB();
    return db.add('outbox', {
      ...item,
      timestamp: Date.now(),
      attempts: 0,
    });
  },
  async getOutbox() {
    const db = await getDB();
    return db.getAllFromIndex('outbox', 'by-timestamp');
  },
  async removeFromOutbox(id: number) {
    const db = await getDB();
    return db.delete('outbox', id);
  },
  async updateOutboxItem(item: OutboxItem) {
    const db = await getDB();
    return db.put('outbox', item);
  },

  async putStaffAssignments(assignments: any[]) {
    const db = await getDB();
    const tx = db.transaction('staff_assignments', 'readwrite');
    await tx.store.clear();
    await Promise.all([...assignments.map(a => tx.store.put(a)), tx.done]);
  },
  async getStaffAssignments() {
    const db = await getDB();
    return db.getAll('staff_assignments');
  },
  async clearStaffAssignments() {
    const db = await getDB();
    return db.clear('staff_assignments');
  },
  async putOrgIndex(index: any) {
    const db = await getDB();
    return db.put('org_index', index);
  },
  async getOrgIndex(orgId: string) {
    const db = await getDB();
    return db.get('org_index', orgId);
  },
  async putDayOfShow(sheet: GigWranglerDB['day_of_show']['value']) {
    const db = await getDB();
    return db.put('day_of_show', sheet);
  },
  async getDayOfShow(gigId: string) {
    const db = await getDB();
    return db.get('day_of_show', gigId);
  },
  async getAllDayOfShow() {
    const db = await getDB();
    return db.getAll('day_of_show');
  },
  async deleteDayOfShow(gigId: string) {
    const db = await getDB();
    return db.delete('day_of_show', gigId);
  },
  async putDayOfShowFile(file: DayOfShowFile) {
    const db = await getDB();
    return db.put('day_of_show_files', file);
  },
  async getDayOfShowFile(id: string) {
    const db = await getDB();
    return db.get('day_of_show_files', id);
  },
  async getAllDayOfShowFiles() {
    const db = await getDB();
    return db.getAll('day_of_show_files');
  },
  async deleteDayOfShowFile(id: string) {
    const db = await getDB();
    return db.delete('day_of_show_files', id);
  },
  /** Stamps queued changes that name no one (queued by the older app) with this person. */
  async adoptUnownedOutbox(userId: string) {
    const db = await getDB();
    const tx = db.transaction('outbox', 'readwrite');
    for (const item of await tx.store.getAll()) {
      if (!item.actor_id && !item.payload?.scanned_by && !item.payload?.assigned_by) {
        await tx.store.put({ ...item, actor_id: userId });
      }
    }
    await tx.done;
  },
  /** Scans parked at a clearing of the cached data, for a gig. */
  async getHeldScans(gigId: string) {
    const db = await getDB();
    return ((await db.getAll('held_scans')) as HeldScan[]).filter((h) => h.gig_id === gigId).map(({ reason, row, outbox_id }) => ({ reason, row, ...(outbox_id != null ? { outbox_id } : {}) }));
  },
  async getAllHeldScans() {
    const db = await getDB();
    return ((await db.getAll('held_scans')) as HeldScan[]).map(({ reason, row, outbox_id }) => ({ reason, row, ...(outbox_id != null ? { outbox_id } : {}) }));
  },
  async removeHeldScans(rows: any[]) {
    const db = await getDB();
    for (const row of rows) await db.delete('held_scans', heldKey(row));
  },
  /** The cached data (not the queued changes), for a sign-in when no owner was recorded. */
  async clearCaches() {
    const db = await getDB();
    // A scan made here that nothing is waiting to send is real data: park it before the cached lists go (never deleted automatically).
    const orphans: HeldScan[] = ((await db.getAll('packing_lists')) as any[])
      .flatMap((l) => (l?.unsent ?? []) as any[])
      .filter((u) => u?.reason === 'orphan' && u.row)
      .map((u) => ({ key: heldKey(u.row), gig_id: u.row.gig_id, reason: 'orphan', row: u.row }));
    for (const held of orphans) await db.put('held_scans', held);
    const stores = ['gigs', 'packing_lists', 'staff_assignments', 'org_index', 'day_of_show', 'day_of_show_files'] as const;
    const tx = db.transaction([...stores], 'readwrite');
    await Promise.all([...stores.map((s) => tx.objectStore(s).clear()), tx.done]);
  },
};
