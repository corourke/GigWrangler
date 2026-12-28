/**
 * Stage 3 part 2: the phone has no desktop kit screens; a kit link typed or bookmarked there opens the matching Gear
 * screen instead. Null when the path isn't a kit path.
 */
export function gearPathForKitPath(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'kits' || parts.length > 3 || (parts.length === 3 && parts[2] !== 'edit')) return null;
  const id = parts[1];
  if (!id) return '/gear';
  return id === 'new' ? '/gear/kits/new' : `/gear/kits/${id}`;
}
