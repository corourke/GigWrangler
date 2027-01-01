/**
 * The tax year the Reports tab opens on: last year until Apr 15 (its return is still being filed),
 * this year from Apr 16. The year list still offers this year and every year with data.
 */
export function defaultReportYear(today: Date = new Date()): number {
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  const beforeFilingDay = month < 4 || (month === 4 && today.getDate() <= 15);
  return beforeFilingDay ? year - 1 : year;
}
