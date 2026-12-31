/** A time as an instant, so "…:00Z", "…:00+00:00" and "…:00.000+00:00" are one moment; unreadable text stays as it is. */
const instant = (value: unknown): string => {
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? String(value ?? '') : String(ms);
};

/** The time of a scan as an instant, for comparing a phone's "…Z" with the server's "…+00:00". */
export const scanInstant = instant;

/**
 * One key per scan held on the phone: its client id, else the fields that identify it. Scans from an older build have no client id,
 * so comparing ids (all undefined) would treat every one of them as the same scan.
 */
export const heldKey = (row: any): string =>
  `${row.gig_id}|${row.client_id ?? `${row.kit_id ?? ''}|${row.asset_id ?? ''}|${row.status ?? ''}|${instant(row.scanned_at)}`}`;

/** The key scans were parked under before times were read as instants, so a scan parked then can still be let go. */
export const legacyHeldKey = (row: any): string =>
  `${row.gig_id}|${row.client_id ?? `${row.kit_id ?? ''}|${row.asset_id ?? ''}|${row.status ?? ''}|${row.scanned_at ?? ''}`}`;
