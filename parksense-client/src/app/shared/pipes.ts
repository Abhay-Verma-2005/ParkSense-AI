import { Pipe, PipeTransform } from '@angular/core';
import { KIND_ICON, KIND_LABEL, PayStatus, VehicleKind } from '../core/models';

@Pipe({ name: 'inr' })
export class InrPipe implements PipeTransform {
  transform(n: number | null | undefined): string {
    const v = n ?? 0; return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: v % 1 ? 2 : 0 }).format(v);
  }
}
@Pipe({ name: 'dur' })
export class DurPipe implements PipeTransform {
  transform(h: number | null | undefined): string {
    const m = Math.max(0, Math.round((h ?? 0) * 60)); const hh = Math.floor(m / 60), mm = m % 60;
    return hh ? `${hh} h ${mm} m` : `${mm} m`;
  }
}
@Pipe({ name: 'kindIcon' }) export class KindIconPipe implements PipeTransform { transform(k: VehicleKind) { return KIND_ICON[k]; } }
@Pipe({ name: 'kindLabel' }) export class KindLabelPipe implements PipeTransform { transform(k: VehicleKind) { return KIND_LABEL[k]; } }
@Pipe({ name: 'statusLabel' })
export class StatusLabelPipe implements PipeTransform {
  transform(s: PayStatus) { return s === 'COMPLETED' ? 'Paid' : s === 'REJECTED' ? 'Failed' : 'Pending'; }
}
