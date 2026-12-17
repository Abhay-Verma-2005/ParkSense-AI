import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { dnfSort } from '../../../core/algorithms/dnf-sorter';
import { AuthService } from '../../../core/auth';
import { BackendStore } from '../../../core/backend-store';
import { Bill, PayStatus } from '../../../core/models';
import { apiError } from '../../../core/parking-api';
import { DurPipe, InrPipe, KindIconPipe, KindLabelPipe, StatusLabelPipe } from '../../../shared/pipes';

@Component({
  selector: 'app-billing',
  imports: [DatePipe, MatButtonModule, MatButtonToggleModule, MatChipsModule, MatIconModule, MatTableModule, DurPipe, InrPipe, KindIconPipe, KindLabelPipe, StatusLabelPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './billing.component.html',
  styleUrl: './billing.component.scss',
})
export class Billing {
  private readonly store = inject(BackendStore);
  private readonly auth = inject(AuthService);
  private readonly snack = inject(MatSnackBar);
  constructor() {
    const token = this.auth.session()?.apiToken;
    if (token) void this.store.loadAgencyBills(token);
  }
  readonly cols = ['vehicle', 'out', 'dur', 'total', 'status', 'act'];
  readonly pageSizes = [8, 20, 0] as const;
  readonly filter = signal<'ALL' | PayStatus>('ALL');
  readonly pageSize = signal<number>(8);
  readonly page = signal<number>(1);
  readonly open = signal<string | null>(null);
  readonly payModes = signal<Record<string, 'Cash' | 'Digital'>>({});
  readonly payingId = signal<string | null>(null);
  private readonly bills = computed(() => {
    const byDate = [...this.store.billsOf(this.auth.agency()?.id ?? '')].sort((a, b) => b.exitMs - a.exitMs);
    return dnfSort(byDate, b => (b.status === 'REJECTED' ? 0 : b.status === 'PENDING' ? 1 : 2));
  });
  private readonly filtered = computed(() => this.bills().filter(b => this.filter() === 'ALL' || b.status === this.filter()));
  readonly totalPages = computed(() => this.pageSize() > 0 ? Math.max(1, Math.ceil(this.filtered().length / this.pageSize())) : 1);
  readonly rows = computed(() => {
    const list = this.filtered();
    const sz = this.pageSize();
    if (sz <= 0) return list;
    const start = (Math.min(this.page(), this.totalPages()) - 1) * sz;
    return list.slice(start, start + sz);
  });
  readonly totals = computed(() => {
    const sum = (s: PayStatus) => this.bills().filter(b => b.status === s).reduce((n, b) => n + b.total, 0);
    return { paid: sum('COMPLETED'), pending: sum('PENDING'), failed: sum('REJECTED') };
  });
  setFilter(f: 'ALL' | PayStatus): void { this.filter.set(f); this.page.set(1); }
  setPageSize(sz: number): void { this.pageSize.set(sz); this.page.set(1); }
  toggle(id: string): void { this.open.update(o => (o === id ? null : id)); }
  payMode(id: string): 'Cash' | 'Digital' { return this.payModes()[id] ?? 'Cash'; }
  setPayMode(id: string, mode: 'Cash' | 'Digital'): void { this.payModes.update(m => ({ ...m, [id]: mode })); }
  paymentMode(txnId?: string): 'Cash' | 'Digital' { return txnId?.startsWith('CASH-') ? 'Cash' : 'Digital'; }

  async markReceived(b: Bill): Promise<void> {
    const token = this.auth.session()?.apiToken;
    if (!token) return;
    this.payingId.set(b.id);
    try {
      const mode = this.payMode(b.id);
      await this.store.markBillReceived(token, b.id, mode);
      this.snack.open(`Payment received (${mode}) for ${b.vehicleNo}.`, 'OK', { duration: 3000 });
    } catch (e) {
      this.snack.open(apiError(e), 'OK', { duration: 3500 });
    } finally {
      this.payingId.set(null);
    }
  }
}
