import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { GigDateFilterDropdown } from './GigDateFilterDropdown';

const open = (props: Partial<React.ComponentProps<typeof GigDateFilterDropdown>> = {}) => {
  const onFutureChange = vi.fn();
  const onPastChange = vi.fn();
  render(
    <GigDateFilterDropdown futureDateFilter="none" pastDateFilter="none" onFutureChange={onFutureChange} onPastChange={onPastChange} {...props} />,
  );
  fireEvent.click(screen.getByRole('button', { name: /All Dates|\+|-/ }));
  return { onFutureChange, onPastChange };
};

// Plan #477 (Cameron 12-08): the dates pull-down gains +90d and -90d.
describe('GigDateFilterDropdown: 90-day entries (#477)', () => {
  it('lists +90d under Future and -90d under Past', () => {
    open();
    expect(screen.getByRole('button', { name: '+90d' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '-90d' })).toBeInTheDocument();
  });

  it('choosing +90d or -90d sets that filter', () => {
    const { onFutureChange, onPastChange } = open();
    fireEvent.click(screen.getByRole('button', { name: '+90d' }));
    expect(onFutureChange).toHaveBeenCalledWith('future-90');
    fireEvent.click(screen.getByRole('button', { name: '-90d' }));
    expect(onPastChange).toHaveBeenCalledWith('past-90');
  });

  it('choosing the selected entry again clears it', () => {
    const { onFutureChange } = open({ futureDateFilter: 'future-90' });
    fireEvent.click(screen.getAllByRole('button', { name: '+90d' }).at(-1)!);
    expect(onFutureChange).toHaveBeenCalledWith('none');
  });

  it('the button reads +90d / -90d when both are chosen', () => {
    render(<GigDateFilterDropdown futureDateFilter="future-90" pastDateFilter="past-90" onFutureChange={vi.fn()} onPastChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: '+90d / -90d' })).toBeInTheDocument();
  });
});
