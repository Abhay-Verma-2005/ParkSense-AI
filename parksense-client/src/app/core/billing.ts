import { Agency } from './models';
/** Port of BillingService.java — 1 h minimum; hours beyond the overtime limit add a per-hour surcharge. */
export interface BillBreakdown { actualHours: number; billedHours: number; rate: number; base: number; overtimeHours: number; overtime: number; total: number }
export const round2 = (n: number) => Math.round(n * 100) / 100;
export function calculateBill(actualHours: number, rate: number, agency: Pick<Agency, 'overtimeLimitHrs' | 'overtimeCharge'>): BillBreakdown {
  const billedHours = actualHours < 1 ? 1 : actualHours;
  const base = billedHours * rate;
  let overtimeHours = 0, overtime = 0;
  if (agency.overtimeLimitHrs > 0 && billedHours > agency.overtimeLimitHrs) {
    overtimeHours = billedHours - agency.overtimeLimitHrs; overtime = overtimeHours * agency.overtimeCharge;
  }
  return { actualHours, billedHours, rate, base: round2(base), overtimeHours, overtime: round2(overtime), total: round2(base + overtime) };
}
export const hoursBetween = (a: number, b: number) => (b - a) / 3_600_000;
