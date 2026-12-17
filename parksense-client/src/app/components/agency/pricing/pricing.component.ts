import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSliderModule } from '@angular/material/slider';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AuthService } from '../../../core/auth';
import { BackendStore } from '../../../core/backend-store';
import { calculateBill } from '../../../core/billing';
import { VEHICLE_KINDS, VehicleKind } from '../../../core/models';
import { InrPipe, KindIconPipe, KindLabelPipe } from '../../../shared/pipes';

@Component({
  selector: 'app-pricing',
  imports: [ReactiveFormsModule, MatButtonModule, MatButtonToggleModule, MatFormFieldModule, MatIconModule, MatInputModule, MatSliderModule, InrPipe, KindIconPipe, KindLabelPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pricing.component.html',
  styleUrl: './pricing.component.scss',
})
export class Pricing {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly store = inject(BackendStore);
  private readonly snack = inject(MatSnackBar);
  readonly kinds = VEHICLE_KINDS;
  readonly kind = signal<VehicleKind>('car'); readonly hours = signal(5);
  readonly form = this.fb.nonNullable.group({
    car: [0, [Validators.required, Validators.min(0)]], bike: [0, [Validators.required, Validators.min(0)]], heavy: [0, [Validators.required, Validators.min(0)]],
    otLimit: [0, [Validators.required, Validators.min(0)]], otCharge: [0, [Validators.required, Validators.min(0)]],
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  readonly b = computed(() => {
    const v = this.value() as ReturnType<typeof this.form.getRawValue>;
    return calculateBill(this.hours(), Number(v[this.kind()]) || 0, { overtimeLimitHrs: Number(v.otLimit) || 0, overtimeCharge: Number(v.otCharge) || 0 });
  });
  constructor() {
    const token = this.auth.session()?.apiToken;
    if (token) void this.injectProfile(token);
  }
  private async injectProfile(token: string): Promise<void> {
    try {
      const a = await this.store.loadAgencyProfile(token);
      this.form.reset({ car: a.rates.car, bike: a.rates.bike, heavy: a.rates.heavy, otLimit: a.overtimeLimitHrs, otCharge: a.overtimeCharge });
    } catch { /* The account page displays its own API error state. */ }
  }
  async save(): Promise<void> {
    const a = this.auth.agency(); if (!a || this.form.invalid) return; const v = this.form.getRawValue();
    await this.auth.updateAgencyAccount({
      name: a.name, ownerName: a.ownerName, phone: a.phone, city: a.city, address: a.address, lat: a.lat, lng: a.lng,
      slots: a.slots, rates: { car: v.car, bike: v.bike, heavy: v.heavy },
      overtimeLimitHrs: v.otLimit, overtimeCharge: v.otCharge,
    });
    this.form.markAsPristine(); this.snack.open('Pricing updated. New checkouts use these rates.', 'OK', { duration: 3500 });
  }
}
