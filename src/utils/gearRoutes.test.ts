import { describe, it, expect } from 'vitest';
import { gearPathForKitPath } from './gearRoutes';

// Stage 3 part 2: a kit link typed or bookmarked on a phone opens the matching Gear screen.
describe('gearPathForKitPath', () => {
  it.each([
    ['/kits', '/gear'],
    ['/kits/', '/gear'],
    ['/kits/new', '/gear/kits/new'],
    ['/kits/k1', '/gear/kits/k1'],
    ['/kits/k1/edit', '/gear/kits/k1'],
  ])('%s -> %s', (from, to) => expect(gearPathForKitPath(from)).toBe(to));
  it('is null for a path that is not a kit path', () => {
    expect(gearPathForKitPath('/gigs')).toBeNull();
    expect(gearPathForKitPath('/kitsx')).toBeNull();
  });
});
