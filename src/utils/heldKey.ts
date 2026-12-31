/**
 * One key per scan held on the phone: its client id, else the fields that identify it. Scans from an older build have no client id,
 * so comparing ids (all undefined) would treat every one of them as the same scan.
 */
export const heldKey = (row: any): string =>
  `${row.gig_id}|${row.client_id ?? `${row.kit_id ?? ''}|${row.asset_id ?? ''}|${row.status ?? ''}|${row.scanned_at ?? ''}`}`;
