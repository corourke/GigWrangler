import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { GigStepper } from './GigStepper';
import type { GigNeighbours } from '../../utils/gigNeighbours';

const list: GigNeighbours = {
  mode: 'list',
  prev: { id: 'a', title: 'Opening Night' },
  next: { id: 'c', title: 'Closing Night' },
  position: { index: 2, total: 27 },
};

// Plan #477 (Cameron 12-08): Previous / Next on the gig page.
describe('GigStepper (#477)', () => {
  it('shows nothing when there is nothing to step through', () => {
    const { container } = render(<GigStepper neighbours={null} onStep={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('has Previous gig and Next gig buttons, each naming the gig it goes to', () => {
    render(<GigStepper neighbours={list} onStep={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Previous gig' })).toHaveAttribute('title', 'Previous gig: Opening Night');
    expect(screen.getByRole('button', { name: 'Next gig' })).toHaveAttribute('title', 'Next gig: Closing Night');
  });

  it('steps to the gig it names', () => {
    const onStep = vi.fn();
    render(<GigStepper neighbours={list} onStep={onStep} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next gig' }));
    expect(onStep).toHaveBeenLastCalledWith('c');
    fireEvent.click(screen.getByRole('button', { name: 'Previous gig' }));
    expect(onStep).toHaveBeenLastCalledWith('a');
  });

  it('says where it is in the list, as a polite announcement', () => {
    render(<GigStepper neighbours={list} onStep={vi.fn()} />);
    const where = screen.getByText('2 of 27');
    expect(where).toHaveAttribute('aria-live', 'polite');
  });

  it('shows no position when stepping by date', () => {
    render(<GigStepper neighbours={{ mode: 'date', prev: list.prev, next: list.next }} onStep={vi.fn()} />);
    expect(screen.queryByText(/^\d+ of \d+$/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next gig' })).toBeInTheDocument();
  });

  it('disables the button that has nowhere to go, and does not step', () => {
    const onStep = vi.fn();
    render(<GigStepper neighbours={{ ...list, prev: null, position: { index: 1, total: 27 } }} onStep={onStep} />);
    const prev = screen.getByRole('button', { name: 'Previous gig' });
    expect(prev).toBeDisabled();
    fireEvent.click(prev);
    expect(onStep).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Next gig' })).toBeEnabled();
  });

  it('can be switched off with a reason, for both buttons', () => {
    const onStep = vi.fn();
    render(<GigStepper neighbours={list} onStep={onStep} disabled disabledReason="Save or cancel your changes first" />);
    for (const name of ['Previous gig', 'Next gig']) {
      const b = screen.getByRole('button', { name });
      expect(b).toBeDisabled();
      expect(b).toHaveAttribute('title', 'Save or cancel your changes first');
    }
  });
});
