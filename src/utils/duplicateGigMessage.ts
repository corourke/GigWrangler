/** The message after a gig is duplicated: a copy starts without the original's loose items, and says so when it had some. */
export function duplicatedGigMessage(base: string, copy: object | null | undefined): string {
  return (copy as { looseItemsNotCopied?: boolean } | null | undefined)?.looseItemsNotCopied ? `${base}. Loose items weren't copied.` : base;
}
