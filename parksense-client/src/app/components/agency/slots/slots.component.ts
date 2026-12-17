import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { allocateSlot } from '../../../core/algorithms/slot-allocator';
import { AuthService } from '../../../core/auth';
import { BackendStore } from '../../../core/backend-store';
import { KIND_LABEL, VEHICLE_KINDS } from '../../../core/models';
import { KindIconPipe } from '../../../shared/pipes';

@Component({
  selector: 'app-slots',
  imports: [DatePipe, MatIconModule, KindIconPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './slots.component.html',
  styleUrl: './slots.component.scss',
})
export class Slots {
  private readonly auth = inject(AuthService);
  private readonly store = inject(BackendStore);

  constructor() {
    const token = this.auth.session()?.apiToken;
    if (token) void Promise.all([this.store.loadAgencyProfile(token), this.store.loadAgencyVehicles(token), this.store.loadAgencyBookings(token)]);
  }

  readonly groups = computed(() => {
    const a = this.auth.agency();
    const id = a?.id ?? '';
    const active = this.store.activeOf(id);
    const reserved = this.store.reservedBookings();
    return VEHICLE_KINDS.map(kind => {
      const total = a?.slots[kind] ?? 0;
      const bySlot = new Map(active.filter(t => t.kind === kind).map(t => [t.slotNo, t]));
      const byBooking = new Map(reserved.filter(b => b.kind === kind).map(b => [b.slotNo, b]));
      const occupied = new Set([...bySlot.keys(), ...byBooking.keys()]);
      const nextSlot = allocateSlot(total, occupied);
      const slots = Array.from({ length: total }, (_, idx) => {
        const no = idx + 1;
        return { no, ticket: bySlot.get(no), booking: bySlot.has(no) ? undefined : byBooking.get(no) };
      });
      return { kind, label: KIND_LABEL[kind], total, used: occupied.size, free: total - occupied.size, nextSlot, slots };
    });
  });
}
