import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { AuthService } from '../../../core/auth';
import { BackendStore } from '../../../core/backend-store';
import { VEHICLE_KINDS } from '../../../core/models';
import { InrPipe } from '../../../shared/pipes';

@Component({
  selector: 'app-overview',
  imports: [RouterLink, MatButtonModule, MatIconModule, MatProgressBarModule, InrPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.scss',
})
export class Overview {
  readonly auth = inject(AuthService);
  private readonly store = inject(BackendStore);
  readonly s = computed(() => {
    const data = this.store.overview();
    const occ = VEHICLE_KINDS.map(kind => ({ kind, total: data?.occupancy[kind].total ?? 0,
      used: data?.occupancy[kind].occupied ?? 0 }));
    return {
      occ, parked: data?.activeVehicles ?? 0, free: occ.reduce((n, o) => n + o.total - o.used, 0),
      paid: data?.revenueTotal ?? 0, due: data?.unpaidBills ?? 0,
      top: data?.topVehicles.map(t => ({ item: t.vehicleNo, count: t.visits })) ?? [],
    };
  });
  constructor() { const token = this.auth.session()?.apiToken; if (token) void this.store.loadAgencyOverview(token); }
}
