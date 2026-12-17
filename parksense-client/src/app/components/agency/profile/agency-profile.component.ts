import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth';
import { BackendStore } from '../../../core/backend-store';
import { CityAutocomplete } from '../../../shared/city-autocomplete.component';

@Component({
  selector: 'app-agency-profile',
  imports: [MatButtonModule, MatIconModule, CityAutocomplete],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './agency-profile.component.html',
  styleUrl: './agency-profile.component.scss',
})
export class AgencyProfile {
  readonly auth = inject(AuthService);
  private readonly store = inject(BackendStore);
  readonly agency = this.auth.agency;
  readonly editing = signal(false);
  readonly saveStatus = signal('');
  readonly saveError = signal('');

  readonly name = signal('');
  readonly ownerName = signal('');
  readonly phone = signal('');
  readonly city = signal('');
  readonly address = signal('');
  readonly bikeSlots = signal(0);
  readonly carSlots = signal(0);
  readonly heavySlots = signal(0);
  readonly bikeRate = signal(10);
  readonly carRate = signal(30);
  readonly heavyRate = signal(60);
  readonly otHrs = signal(8);
  readonly otCharge = signal(20);
  readonly password = signal('');
  readonly confirmPassword = signal('');

  constructor() {
    const token = this.auth.session()?.apiToken;
    if (token) void this.store.loadAgencyProfile(token);
    effect(() => {
      this.agency();
      if (!this.editing()) this.sync();
    });
  }

  private sync(): void {
    const a = this.agency();
    if (!a) return;
    this.name.set(a.name);
    this.ownerName.set(a.ownerName);
    this.phone.set(a.phone);
    this.city.set(a.city);
    this.address.set(a.address);
    this.bikeSlots.set(a.slots.bike);
    this.carSlots.set(a.slots.car);
    this.heavySlots.set(a.slots.heavy);
    this.bikeRate.set(a.rates.bike);
    this.carRate.set(a.rates.car);
    this.heavyRate.set(a.rates.heavy);
    this.otHrs.set(a.overtimeLimitHrs);
    this.otCharge.set(a.overtimeCharge);
    this.password.set('');
    this.confirmPassword.set('');
  }

  startEdit(): void {
    this.sync();
    this.saveError.set('');
    this.saveStatus.set('');
    this.editing.set(true);
  }

  async save(): Promise<void> {
    this.saveError.set('');
    this.saveStatus.set('');
    const a = this.agency();
    const cityName = this.city().trim();
    if (!a || !this.name().trim() || cityName.length < 2 || this.address().trim().length < 5) {
      this.saveError.set('Please enter a valid agency name, city, and street address.');
      return;
    }
    if (this.bikeSlots() + this.carSlots() + this.heavySlots() < 1) {
      this.saveError.set('Add at least 1 parking slot.');
      return;
    }
    if (this.password() && this.password() !== this.confirmPassword()) {
      this.saveError.set('Password and confirm password do not match.');
      return;
    }
    await this.auth.updateAgencyAccount({
      name: this.name(),
      ownerName: this.ownerName(),
      phone: this.phone(),
      city: cityName,
      address: this.address(),
      lat: a.lat,
      lng: a.lng,
      slots: { bike: this.bikeSlots(), car: this.carSlots(), heavy: this.heavySlots() },
      rates: { bike: this.bikeRate(), car: this.carRate(), heavy: this.heavyRate() },
      overtimeLimitHrs: this.otHrs(),
      overtimeCharge: this.otCharge(),
      ...(this.password() ? { password: this.password() } : {}),
    });
    this.editing.set(false);
    this.saveStatus.set('Agency info updated successfully.');
  }
}
