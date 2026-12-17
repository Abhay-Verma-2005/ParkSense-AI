import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { allocateSlot } from '../../../core/algorithms/slot-allocator';
import { AuthService } from '../../../core/auth';
import { BackendStore } from '../../../core/backend-store';
import { Ticket, VEHICLE_KINDS, VehicleKind } from '../../../core/models';
import { AgencyBooking, apiError } from '../../../core/parking-api';
import { KindIconPipe, KindLabelPipe } from '../../../shared/pipes';

@Component({
  selector: 'app-vehicles',
  imports: [DatePipe, ReactiveFormsModule, MatButtonModule, MatButtonToggleModule, MatFormFieldModule, MatIconModule, MatInputModule, MatTableModule, KindIconPipe, KindLabelPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './vehicles.component.html',
  styleUrl: './vehicles.component.scss',
})
export class Vehicles {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly store = inject(BackendStore);
  private readonly snack = inject(MatSnackBar);

  constructor() {
    const token = this.auth.session()?.apiToken;
    if (token) void Promise.all([this.store.loadAgencyProfile(token), this.store.loadAgencyVehicles(token), this.store.loadAgencyBookings(token)]);
  }

  readonly kinds = VEHICLE_KINDS;
  readonly cols = ['vehicle', 'slot', 'in', 'act'];
  readonly busy = signal(false);
  readonly error = signal('');

  readonly form = this.fb.nonNullable.group({
    kind: ['car' as VehicleKind, [Validators.required]],
    vehicleNo: ['', [Validators.required, Validators.minLength(4)]],
    ownerName: ['', [Validators.required, Validators.minLength(2)]],
  });

  private readonly selectedKind = toSignal(this.form.controls.kind.valueChanges, { initialValue: 'car' as VehicleKind });
  readonly active = computed(() => this.store.activeOf(this.auth.agency()?.id ?? ''));
  readonly reserved = this.store.reservedBookings;
  readonly nextSlot = computed(() => {
    const a = this.auth.agency();
    const kind = this.selectedKind();
    if (!a) return null;
    const occupied = new Set([
      ...this.active().filter(t => t.kind === kind).map(t => t.slotNo),
      ...this.reserved().filter(b => b.kind === kind).map(b => b.slotNo),
    ]);
    return allocateSlot(a.slots[kind], occupied);
  });

  async enter(): Promise<void> {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const token = this.auth.session()?.apiToken;
    if (!token) return;
    this.busy.set(true);
    this.error.set('');
    const v = this.form.getRawValue();
    try {
      const t = await this.store.enter(token, { kind: v.kind, vehicleNo: v.vehicleNo.trim().toUpperCase(), ownerName: v.ownerName.trim() });
      this.form.patchValue({ vehicleNo: '', ownerName: '' });
      this.form.markAsPristine();
      this.snack.open(`${t.vehicleNo} parked in slot #${t.slotNo}.`, 'OK', { duration: 3000 });
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.busy.set(false);
    }
  }

  async acceptBooking(b: AgencyBooking): Promise<void> {
    const token = this.auth.session()?.apiToken;
    if (!token) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const t = await this.store.enter(token, { kind: b.kind, vehicleNo: b.vehicleNo, ownerName: b.ownerName });
      this.snack.open(`${t.vehicleNo} accepted & parked in slot #${t.slotNo}. Timer started.`, 'OK', { duration: 3000 });
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.busy.set(false);
    }
  }

  async exit(t: Ticket): Promise<void> {
    const token = this.auth.session()?.apiToken;
    if (!token) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const bill = await this.store.checkout(token, t.id);
      this.snack.open(`Checked out ${t.vehicleNo}. Bill: ₹${bill.total}`, 'OK', { duration: 3500 });
    } catch (e) {
      this.error.set(apiError(e));
    } finally {
      this.busy.set(false);
    }
  }
}
