import { describe, it, expect } from 'vitest';
import { defaultReportYear } from './reportYear';

// Until Apr 15 the year to look at is last year's (its return is being filed); from Apr 16 it is this year.
describe('defaultReportYear', () => {
  const on = (m: number, d: number, y = 2027) => new Date(y, m - 1, d, 12);

  it('is last year on Jan 1', () => expect(defaultReportYear(on(1, 1))).toBe(2026));
  it('is last year on Jan 5', () => expect(defaultReportYear(on(1, 5))).toBe(2026));
  it('is last year on Feb 29 of a leap year', () => expect(defaultReportYear(on(2, 29, 2028))).toBe(2027));
  it('is last year on Apr 15, the last day', () => expect(defaultReportYear(on(4, 15))).toBe(2026));
  it('is last year late on Apr 15', () => expect(defaultReportYear(new Date(2027, 3, 15, 23, 59))).toBe(2026));
  it('is this year on Apr 16', () => expect(defaultReportYear(on(4, 16))).toBe(2027));
  it('is this year on Dec 31', () => expect(defaultReportYear(on(12, 31))).toBe(2027));
});
