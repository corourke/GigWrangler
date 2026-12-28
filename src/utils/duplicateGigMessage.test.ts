import { describe, it, expect } from 'vitest';
import { duplicatedGigMessage } from './duplicateGigMessage';

describe('duplicatedGigMessage', () => {
  it('is the plain message for a gig with no loose items', () => {
    expect(duplicatedGigMessage('Gig duplicated', { id: 'x' })).toBe('Gig duplicated');
    expect(duplicatedGigMessage('Gig duplicated', null)).toBe('Gig duplicated');
  });
  it('adds that the loose items were not copied, only when the original had some', () => {
    expect(duplicatedGigMessage('Gig duplicated', { looseItemsNotCopied: true })).toBe("Gig duplicated. Loose items weren't copied.");
    expect(duplicatedGigMessage('Gig duplicated successfully', { looseItemsNotCopied: true })).toBe("Gig duplicated successfully. Loose items weren't copied.");
  });
});
