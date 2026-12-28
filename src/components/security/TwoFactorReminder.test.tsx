import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import TwoFactorReminder from './TwoFactorReminder';
import { daysLeft } from './daysLeft';

afterEach(() => vi.useRealTimers());

describe('TwoFactorReminder', () => {
  it('counts whole days left, never below zero', () => {
    const now = new Date('2026-11-07T12:00:00Z');
    expect(daysLeft('2026-11-21T12:00:00Z', now)).toBe(14);
    expect(daysLeft('2026-11-08T01:00:00Z', now)).toBe(1);
    expect(daysLeft('2026-11-01T00:00:00Z', now)).toBe(0);
  });

  // The sign-in rule says which roles must use two-factor (Admins, or Admins and Managers), so the wording follows the person.
  it('tells the person how long they have and links to set it up', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-07T12:00:00Z'));
    render(<MemoryRouter><TwoFactorReminder requiredAfter="2026-11-17T12:00:00Z" /></MemoryRouter>);
    expect(screen.getByText(/^Two-factor sign-in will be required for you in 10 days\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /set it up/i })).toHaveAttribute('href', '/settings/security');
  });

  it('says "1 day" for a single day left', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-07T12:00:00Z'));
    render(<MemoryRouter><TwoFactorReminder requiredAfter="2026-11-08T12:00:00Z" /></MemoryRouter>);
    expect(screen.getByText(/required for you in 1 day\./)).toBeInTheDocument();
  });

  it('names no role, so it reads right for a Manager covered by the rule too', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-07T12:00:00Z'));
    render(<MemoryRouter><TwoFactorReminder requiredAfter="2026-11-17T12:00:00Z" /></MemoryRouter>);
    expect(screen.getByRole('status').textContent).not.toMatch(/admin|manager/i);
  });
});
