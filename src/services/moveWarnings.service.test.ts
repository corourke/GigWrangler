import { describe, it, expect, vi, beforeEach } from 'vitest';
import { loadMoveWarnings } from './moveWarnings.service';
import { getKitUpcomingGigs } from './kitGigs.service';
import { kitHasTrackingOnGig } from './gigLooseKit.service';

vi.mock('./kitGigs.service', () => ({ getKitUpcomingGigs: vi.fn() }));
vi.mock('./gigLooseKit.service', () => ({ kitHasTrackingOnGig: vi.fn() }));

const gig = (n: number) => ({ assignmentId: `a${n}`, gigId: `g${n}`, title: `Gig ${n}`, start: '2027-01-05T18:00:00Z', end: '2027-01-05T23:00:00Z' });
const FOH = { id: 'foh', name: 'FOH Rack' };
const MON = { id: 'mon', name: 'Monitors' };

beforeEach(() => {
  vi.clearAllMocks();
  (getKitUpcomingGigs as any).mockResolvedValue([]);
  (kitHasTrackingOnGig as any).mockResolvedValue(false);
});

describe('loadMoveWarnings (moving a line between kits; warn only)', () => {
  it('says nothing when neither kit is on an upcoming gig', async () => {
    await expect(loadMoveWarnings('org-1', [FOH, MON])).resolves.toEqual([]);
    expect(getKitUpcomingGigs).toHaveBeenCalledWith('foh', 'org-1');
    expect(getKitUpcomingGigs).toHaveBeenCalledWith('mon', 'org-1');
  });
  it('says how many upcoming gigs use each kit it touches', async () => {
    (getKitUpcomingGigs as any).mockImplementation(async (id: string) => (id === 'foh' ? [gig(1), gig(2)] : id === 'mon' ? [gig(3)] : []));
    await expect(loadMoveWarnings('org-1', [FOH, MON])).resolves.toEqual([
      'FOH Rack is used on 2 upcoming gigs. Moving this changes what they pack.',
      'Monitors is used on 1 upcoming gig. Moving this changes what it packs.',
    ]);
  });
  it('names each gig that already has packing progress for the kit', async () => {
    (getKitUpcomingGigs as any).mockImplementation(async (id: string) => (id === 'foh' ? [gig(1), gig(2)] : []));
    (kitHasTrackingOnGig as any).mockImplementation(async (_kit: string, gigId: string) => gigId === 'g2');
    const out = await loadMoveWarnings('org-1', [FOH, MON]);
    expect(out).toContain('Gig 2 already has packing progress for FOH Rack.');
    expect(out).not.toContain('Gig 1 already has packing progress for FOH Rack.');
    expect(kitHasTrackingOnGig).toHaveBeenCalledWith('foh', 'g2');
  });
  it('is a second look, not a gate: a failed read says nothing', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    (getKitUpcomingGigs as any).mockRejectedValue(new Error('down'));
    await expect(loadMoveWarnings('org-1', [FOH, MON])).resolves.toEqual([]);
    errors.mockRestore();
  });
  it('a failed packing check still gives the gig-count warning', async () => {
    (getKitUpcomingGigs as any).mockResolvedValue([gig(1)]);
    (kitHasTrackingOnGig as any).mockRejectedValue(new Error('down'));
    const out = await loadMoveWarnings('org-1', [FOH]);
    expect(out).toEqual(['FOH Rack is used on 1 upcoming gig. Moving this changes what it packs.']);
  });

  it('words the warning for adding to a kit, not moving (adding records to a kit from Equipment)', async () => {
    (getKitUpcomingGigs as any).mockImplementation(async (id: string) => (id === 'foh' ? [gig(1), gig(2)] : id === 'mon' ? [gig(3)] : []));
    await expect(loadMoveWarnings('org-1', [FOH, MON], 'add')).resolves.toEqual([
      'FOH Rack is used on 2 upcoming gigs. Adding to it changes what they pack.',
      'Monitors is used on 1 upcoming gig. Adding to it changes what it packs.',
    ]);
  });
});
