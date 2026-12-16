import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { ConflictWarning } from './ConflictWarning';
import { Conflict } from '../services/conflictDetection.service';

const mockConflicts: Conflict[] = [
  {
    level: 'conflict',
    type: 'staff',
    gig_id: 'gig-1',
    gig_title: 'Test Gig 1',
    start: '2024-01-01T10:00:00Z',
    end: '2024-01-01T12:00:00Z',
    details: {
      conflicting_staff: [
        { user_id: 'user-1', name: 'John Doe' },
        { user_id: 'user-2', name: 'Jane Smith' }
      ]
    }
  },
  {
    level: 'conflict',
    type: 'venue',
    gig_id: 'gig-2',
    gig_title: 'Test Gig 2',
    start: '2024-01-01T14:00:00Z',
    end: '2024-01-01T16:00:00Z',
    details: {
      venue_id: 'venue-1',
      venue_name: 'Test Venue'
    }
  }
];

describe('ConflictWarning', () => {
  it('renders nothing when there are no conflicts', () => {
    const { container } = render(<ConflictWarning conflicts={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders alert style when showAsCard is false', () => {
    render(<ConflictWarning conflicts={mockConflicts} />);
    expect(screen.getByText('2 Conflicts Detected')).toBeInTheDocument();
    expect(screen.getByText(/Test Gig 1/)).toBeInTheDocument();
    expect(screen.getByText(/Test Gig 2/)).toBeInTheDocument();
  });

  it('renders card style when showAsCard is true', () => {
    render(<ConflictWarning conflicts={mockConflicts} showAsCard={true} />);
    expect(screen.getByText('Conflicts Detected (2)')).toBeInTheDocument();
    expect(screen.getByText('Staff Conflict')).toBeInTheDocument();
    expect(screen.getByText('Venue Conflict')).toBeInTheDocument();
  });

  it('displays correct conflict details for staff conflicts', () => {
    render(<ConflictWarning conflicts={[mockConflicts[0]]} showAsCard={true} />);
    expect(screen.getByText('Staff conflict with: John Doe, Jane Smith')).toBeInTheDocument();
  });

  it('displays correct conflict details for venue conflicts', () => {
    render(<ConflictWarning conflicts={[mockConflicts[1]]} showAsCard={true} />);
    expect(screen.getByText('Venue conflict at: Test Venue')).toBeInTheDocument();
  });

  it('calls onViewGig when View Gig button is clicked', () => {
    const mockOnViewGig = vi.fn();
    render(
      <ConflictWarning
        conflicts={[mockConflicts[0]]}
        showAsCard={true}
        onViewGig={mockOnViewGig}
      />
    );

    const viewButton = screen.getByText('View Gig');
    fireEvent.click(viewButton);

    expect(mockOnViewGig).toHaveBeenCalledWith('gig-1');
  });

  it('does not render View Gig button when onViewGig is not provided', () => {
    render(<ConflictWarning conflicts={[mockConflicts[0]]} showAsCard={true} />);
    expect(screen.queryByText('View Gig')).not.toBeInTheDocument();
  });

  describe('an Act participant conflict (#170)', () => {
    const actConflict: Conflict = {
      level: 'conflict',
      type: 'venue',
      gig_id: 'gig-3',
      gig_title: 'Test Gig 3',
      start: '2024-01-01T14:00:00Z',
      end: '2024-01-01T16:00:00Z',
      details: { venue_id: 'org-act', venue_name: 'Neon Orchard', role: 'Act' },
    };

    it('is labelled as an act on the card', () => {
      render(<ConflictWarning conflicts={[actConflict]} showAsCard={true} />);
      expect(screen.getByText('Act Conflict')).toBeInTheDocument();
      expect(screen.getByText('Act conflict with: Neon Orchard')).toBeInTheDocument();
      expect(screen.queryByText(/Venue/)).not.toBeInTheDocument();
    });

    it('is labelled as an act in the banner', () => {
      render(<ConflictWarning conflicts={[actConflict]} />);
      expect(screen.getByText(/Act conflict with: Neon Orchard/)).toBeInTheDocument();
      expect(screen.queryByText(/Venue conflict/)).not.toBeInTheDocument();
    });
  });
});
// #184 (mockup screen 10): not enough of an item at the same time across gigs.
describe('ConflictWarning: items short (#184)', () => {
  const need = (total: number, kit = 'Club Lighting Package') => ({ total, kits: [{ kit_name: kit, quantity: total }] });
  const short = (over: Record<string, any> = {}): Conflict => ({
    level: 'conflict', type: 'equipment', gig_id: 'gig-2', gig_title: 'Saturday Club Night',
    start: '2026-10-11T03:00:00Z', end: '2026-10-11T08:00:00Z',
    details: {
      conflicting_kits: [],
      items_short: [{
        item_id: 'trio', item_name: 'Chauvet Intimidator Trio', needed: 8, available: 6, short: 2,
        // 23:00 on Oct 10 in Los Angeles is already Oct 11 in UTC.
        peak_at: '2026-10-11T06:00:00Z', timezone: 'America/Los_Angeles',
        this_gig: need(4), others: [{ gig_title: 'Saturday Club Night', need: need(4) }],
      }],
      ...over,
    },
  });

  it('the compact alert says what is short', () => {
    render(<ConflictWarning conflicts={[short()]} />);
    expect(screen.getByText(/Not enough equipment: Chauvet Intimidator Trio \(8 needed, 6 available\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Equipment conflict with kits/)).not.toBeInTheDocument();
  });

  it('the card says how many short on the day, in the gig\'s timezone, and which kits ask for them', () => {
    render(<ConflictWarning conflicts={[short()]} showAsCard />);
    const item = screen.getByText('Chauvet Intimidator Trio').closest('p')!;
    expect(item).toHaveTextContent('Chauvet Intimidator Trio: 8 needed on Oct 10, 2026, 6 available. 2 short.');
    expect(screen.getByText('This gig: 4 (Club Lighting Package × 4) · Saturday Club Night: 4 (Club Lighting Package × 4)')).toBeInTheDocument();
  });

  it('lists every gig that adds to the peak, so the numbers add up', () => {
    const three = short();
    three.details.items_short[0] = { ...three.details.items_short[0], needed: 6, short: 0,
      this_gig: need(2), others: [{ gig_title: 'A', need: need(2, 'Kit A') }, { gig_title: 'B', need: need(2, 'Kit B') }] };
    render(<ConflictWarning conflicts={[three]} showAsCard />);
    expect(screen.getByText('This gig: 2 (Club Lighting Package × 2) · A: 2 (Kit A × 2) · B: 2 (Kit B × 2)')).toBeInTheDocument();
  });

  it('never says "Equipment conflict with kits:" with nothing after it', () => {
    render(<ConflictWarning conflicts={[short({ items_short: [], conflicting_kits: [] })]} />);
    expect(screen.queryByText(/with kits:\s*$/)).not.toBeInTheDocument();
    expect(screen.getByText(/Equipment conflict$/)).toBeInTheDocument();
  });
});

// #503: a clash through a Prep window is labelled Prep, with the Prep window's own time.
describe('ConflictWarning: Prep clashes (#503)', () => {
  const prepClash = (prep: Conflict['prep'], details: Record<string, any> = {}): Conflict => ({
    level: 'conflict', type: 'staff', gig_id: 'gig-9', gig_title: 'Spring Show',
    start: '2026-07-10T15:00:00.000Z', end: '2026-07-10T17:00:00.000Z',
    details: { conflicting_staff: [{ user_id: 'u1', name: 'Sam Roadie' }], ...details },
    prep,
  });
  const window = { start: '2026-07-10T15:00:00.000Z', end: '2026-07-10T17:00:00.000Z' };

  it('says the other gig\'s Prep time clashes, in the card, with a Prep badge', () => {
    render(<ConflictWarning showAsCard conflicts={[prepClash({ other_gig: window })]} />);
    expect(screen.getByText('Prep')).toBeInTheDocument();
    expect(screen.getByText(/Clash in Spring Show's Prep time \(/)).toBeInTheDocument();
  });

  it('says this gig\'s Prep time clashes when it is the checked gig\'s window', () => {
    render(<ConflictWarning showAsCard conflicts={[prepClash({ this_gig: window })]} />);
    expect(screen.getByText(/Clash in this gig's Prep time \(/)).toBeInTheDocument();
  });

  it('in the gig list, names the other gig whose Prep time clashes', () => {
    render(<ConflictWarning showAsCard conflicts={[prepClash({ this_gig: window }, { other_gig_title: 'Winter Gala' })]} />);
    expect(screen.getByText(/Clash in Winter Gala's Prep time \(/)).toBeInTheDocument();
  });

  it('says both when both sides are Prep time', () => {
    render(<ConflictWarning showAsCard conflicts={[prepClash({ this_gig: window, other_gig: window })]} />);
    expect(screen.getByText(/Clash between Prep times: this gig's \(.*\) and Spring Show's \(/)).toBeInTheDocument();
  });

  it('in the compact banner too', () => {
    render(<ConflictWarning conflicts={[prepClash({ other_gig: window })]} />);
    expect(screen.getByText(/Prep: clash in Spring Show's Prep time/)).toBeInTheDocument();
  });

  it('a clash on the gigs\' own days has no Prep label', () => {
    render(<ConflictWarning showAsCard conflicts={[prepClash(undefined)]} />);
    expect(screen.queryByText('Prep')).not.toBeInTheDocument();
    expect(screen.queryByText(/Prep time/)).not.toBeInTheDocument();
  });
});

