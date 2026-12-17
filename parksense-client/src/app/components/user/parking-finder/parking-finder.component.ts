import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AuthService } from '../../../core/auth';
import { ParkingApi, BookingProfileStatus, CitySuggestion, DriverProfile, ReverseGeocodedAddress, apiError } from '../../../core/parking-api';
import { Bill, KIND_ICON, KIND_LABEL, ParkingAgency, ParkingBooking, VehicleKind, VEHICLE_KINDS } from '../../../core/models';
import { InrPipe, StatusLabelPipe } from '../../../shared/pipes';

interface UserLocation { name: string; state: string; lat?: number; lng?: number; source: 'gps' | 'manual'; label: string; address?: string }
interface StoredLocation { name: string; state: string; label: string; address?: string; savedAt: number }

const LOCATION_STORAGE_KEY = 'parksense.user.location.v1';
const LOCATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

@Component({
  selector: 'app-parking-finder',
  imports: [DatePipe, DecimalPipe, MatButtonModule, MatIconModule, MatProgressSpinnerModule, InrPipe, StatusLabelPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-agencies]': "tab() === 'agencies'" },
  templateUrl: './parking-finder.component.html',
  styleUrl: './parking-finder.component.scss',
})
export class ParkingFinder {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ParkingApi);
  private readonly snack = inject(MatSnackBar);
  private readonly session = this.auth.session;
  readonly tab = input<'agencies' | 'bookings'>('agencies');
  readonly bookingSearch = input('');
  readonly bookingStatusFilter = input<'all' | 'confirmed' | 'cancelled' | 'paid' | 'unpaid'>('all');
  readonly bookingPage = input(1);
  readonly bookingPageSize = input(8);
  readonly userBills = input<Bill[]>([]);
  readonly kinds = VEHICLE_KINDS;
  readonly kindLabels = KIND_LABEL;
  readonly kindIcons = KIND_ICON;
  readonly locationPrompt = signal(true);
  readonly locationError = signal('');
  readonly cityText = signal('');
  readonly citySuggestions = signal<CitySuggestion[]>([]);
  readonly selectedCity = signal<CitySuggestion | null>(null);
  readonly showCitySuggestions = signal(true);
  readonly citySearchBusy = signal(false);
  readonly pendingGps = signal<{ lat: number; lng: number } | null>(null);
  readonly gpsAddress = signal('');
  readonly gpsBusy = signal(false);
  readonly locationReview = signal('');
  readonly location = signal<UserLocation | null>(null);
  readonly query = signal('');
  readonly typeFilter = signal<'all' | VehicleKind>('all');
  readonly typeMenuOpen = signal(false);
  readonly vehicleKind = signal<VehicleKind>('car');
  readonly selectedTypeKind = computed<VehicleKind>(() => this.typeFilter() === 'all' ? 'car' : (this.typeFilter() as VehicleKind));
  readonly vehicleNo = signal('');
  readonly profile = signal<DriverProfile | null>(null);
  readonly bookingProfileStatus = signal<BookingProfileStatus>({ hasDrivingLicense: false, hasMobile: false, hasVehicle: false, isComplete: false });
  readonly agencies = signal<ParkingAgency[]>([]);
  readonly bookings = signal<ParkingBooking[]>([]);
  private readonly matchingBookings = computed(() => {
    const q = this.bookingSearch().trim().toLowerCase();
    const f = this.bookingStatusFilter();
    return [...this.bookings()]
      .sort((a, b) => Date.parse(b.bookedAt) - Date.parse(a.bookedAt))
      .filter(b => {
        if (f === 'confirmed' && b.status !== 'Confirmed') return false;
        if (f === 'cancelled' && b.status !== 'Cancelled') return false;
        if (f === 'paid' || f === 'unpaid') return false;
        if (!q) return true;
        return `${b.agencyName} ${b.vehicleNo} ${b.city} ${b.address} ${b.slotNo}`.toLowerCase().includes(q);
      });
  });
  readonly matchingBookingCount = computed(() => this.matchingBookings().length);
  readonly filteredBookings = computed(() => {
    const list = this.matchingBookings();
    const sz = this.bookingPageSize();
    if (sz <= 0) return list;
    const start = (Math.max(1, this.bookingPage()) - 1) * sz;
    return list.slice(start, start + sz);
  });
  readonly activeBookings = computed(() =>
    this.filteredBookings().filter(b => b.status === 'Confirmed' || b.status === 'Arrived'));
  readonly historyBookings = computed(() =>
    this.filteredBookings().filter(b => b.status !== 'Confirmed' && b.status !== 'Arrived'));
  readonly selectedBooking = signal<ParkingBooking | null>(null);
  readonly selectedId = signal<string | null>(null);
  readonly vehicleMenuOpen = signal(false);
  readonly selected = computed(() => this.agencies().find(a => a.id === this.selectedId()) ?? null);
  readonly loading = signal(false);
  readonly bookingBusy = signal(false);
  readonly error = signal('');
  readonly nowMs = signal(Date.now());
  readonly vehicles = computed(() => {
    const list = this.profile()?.vehicleNos ?? this.auth.driver()?.vehicleNos ?? [];
    const current = this.vehicleNo();
    return list.includes(current) ? list : [...list, ...(current ? [current] : [])].filter(Boolean);
  });
  readonly registeredVehicles = computed(() => {
    const p = this.profile();
    const fallbackKind = this.vehicleKind();
    if (p?.vehicles?.length) {
      return p.vehicles.map(v => ({
        vehicleNo: v.vehicleNo.toUpperCase(),
        kind: (v.kind.toLowerCase() === 'bike' || v.kind.toLowerCase() === 'heavy' ? v.kind.toLowerCase() : 'car') as VehicleKind,
      }));
    }
    return (p?.vehicleNos ?? this.auth.driver()?.vehicleNos ?? [])
      .filter(Boolean)
      .map(v => ({ vehicleNo: v.toUpperCase(), kind: fallbackKind }));
  });
  readonly activeBookedVehicleNos = computed(() =>
    new Set(this.bookings()
      .filter(b => b.status === 'Confirmed' || (b.status === 'Arrived' && !!b.entryAt))
      .map(b => b.vehicleNo.toUpperCase())));
  readonly availableBookingVehicles = computed(() =>
    this.registeredVehicles().filter(v => !this.activeBookedVehicleNos().has(v.vehicleNo)));
  readonly selectedBookVehicle = computed(() => {
    const cur = this.vehicleNo().toUpperCase();
    const vehicles = this.registeredVehicles();
    return vehicles.find(v => v.vehicleNo === cur) ?? this.availableBookingVehicles()[0] ?? vehicles[0] ?? null;
  });
  readonly selectedVehicleBooked = computed(() => {
    const selected = this.selectedBookVehicle();
    return !selected || this.activeBookedVehicleNos().has(selected.vehicleNo);
  });
  readonly displayName = computed(() => this.profile()?.name ?? this.auth.session()?.name ?? 'Customer');
  readonly profilePhone = computed(() => this.profile()?.phone ?? this.auth.driver()?.phone ?? 'Phone not set');
  readonly profileComplete = computed(() => {
    if (this.bookingProfileStatus().isComplete && !!this.vehicleNo().trim()) return true;
    const dl = (this.profile()?.drivingLicenseNo ?? this.auth.driver()?.drivingLicenseNo ?? '').trim();
    return !!this.profilePhone().trim() && this.profilePhone() !== 'Phone not set' &&
      !!this.vehicleNo().trim() &&
      this.vehicles().includes(this.vehicleNo()) &&
      !!dl;
  });
  private citySearchTimer: ReturnType<typeof setTimeout> | undefined;
  private citySearchRequest = 0;

  constructor() {
    effect(() => {
      const driver = this.auth.driver();
      if (!driver) return;
      this.profile.set({
        id: driver.id,
        name: driver.name,
        phone: driver.phone,
        age: driver.age,
        drivingLicenseNo: driver.drivingLicenseNo,
        vehicleNos: driver.vehicleNos,
        vehicles: driver.vehicles,
      });
      if (!this.vehicleNo() && driver.vehicleNos[0]) this.vehicleNo.set(driver.vehicleNos[0]);
      this.setProfileStatus(this.profile()!);
    });
    if (this.session()?.apiToken) {
      void this.loadProfile();
      void this.loadBookingProfileStatus();
      void this.loadBookings();
    }
    const saved = this.loadSavedLocation();
    if (saved) {
      this.location.set({ ...saved, source: 'manual' });
      this.cityText.set(saved.name);
      this.locationPrompt.set(false);
      this.locationReview.set(saved.address ?? 'Your saved city is selected. Change it any time from location settings.');
      void this.search();
    }
    void this.loadCitySuggestions('');
    const tick = setInterval(() => this.nowMs.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
  }

  async loadProfile(): Promise<DriverProfile | null> {
    const token = this.session()?.apiToken;
    if (!token) return null;
    try {
      const profile = await this.api.profile(token);
      this.profile.set(profile);
      const currentVehicle = this.vehicleNo().toUpperCase();
      if (!profile.vehicleNos.some(v => v.toUpperCase() === currentVehicle)) {
        this.vehicleNo.set(profile.vehicleNos[0] ?? '');
      }
      const selectedVehicle = profile.vehicles?.find(v => v.vehicleNo.toUpperCase() === this.vehicleNo().toUpperCase());
      if (selectedVehicle) this.vehicleKind.set(this.toVehicleKind(selectedVehicle.kind));
      this.setProfileStatus(profile);
      return profile;
    } catch (e) { this.error.set(apiError(e)); return null; }
  }

  private async loadBookingProfileStatus(): Promise<void> {
    const token = this.session()?.apiToken;
    if (!token) return;
    try { this.bookingProfileStatus.set(await this.api.bookingProfileStatus(token)); }
    catch { /* Keep the completion notice visible until profile status can be checked. */ }
  }

  private setProfileStatus(profile: DriverProfile): void {
    const hasDrivingLicense = !!profile.drivingLicenseNo?.trim();
    const hasMobile = !!profile.phone?.trim();
    const hasVehicle = profile.vehicleNos.some(v => !!v.trim());
    this.bookingProfileStatus.set({ hasDrivingLicense, hasMobile, hasVehicle, isComplete: hasDrivingLicense && hasMobile && hasVehicle });
  }

  async loadBookings(): Promise<void> {
    const token = this.session()?.apiToken;
    if (!token) return;
    try { this.bookings.set(await this.api.bookings(token)); }
    catch (e) { this.error.set(apiError(e)); }
  }

  openLocationPrompt(): void {
    this.locationError.set('');
    this.locationPrompt.set(true);
  }

  syncProfile(patch: { name: string; phone: string; age: number; drivingLicenseNo?: string; vehicleNos: string[] }): void {
    const cur = this.profile();
    const profile = { id: cur?.id ?? this.auth.session()?.id ?? 'user', ...patch, drivingLicenseNo: patch.drivingLicenseNo ?? cur?.drivingLicenseNo ?? '' };
    this.profile.set(profile);
    this.setProfileStatus(profile);
    if (patch.vehicleNos.length && !patch.vehicleNos.includes(this.vehicleNo())) {
      this.vehicleNo.set(patch.vehicleNos[0]);
    }
  }

  availability(agency: ParkingAgency, kind: VehicleKind) { return agency.vehicles[kind]; }

  async useGps(): Promise<void> {
    this.locationError.set('');
    if (!navigator.geolocation) { this.locationError.set('Location is not supported here. Choose a city below.'); return; }
    this.gpsBusy.set(true);
    this.pendingGps.set(null); this.gpsAddress.set(''); this.cityText.set(''); this.selectedCity.set(null); this.locationReview.set('');
    navigator.geolocation.getCurrentPosition(position => {
      const { latitude: lat, longitude: lng } = position.coords;
      this.pendingGps.set({ lat, lng });
      void this.api.reverseGeocodeAddress(lat, lng).then(async (result: ReverseGeocodedAddress) => {
        const address = result.address ?? {};
        if (address.country_code && address.country_code.toLowerCase() !== 'in') {
          this.cityText.set(''); this.selectedCity.set(null);
          this.pendingGps.set(null);
          this.locationReview.set('Your GPS location is outside India. Choose an Indian city to continue.');
        } else {
          const settlement = [address.city, address.town, address.village, address.hamlet].find(value => !!value?.trim())?.trim();
          const district = address.county?.replace(/\s+district$/i, '').trim();
          const state = address.state?.trim() || 'India';
          const fullAddress = result.display_name?.trim() || [address.road, address.neighbourhood, address.suburb,
          address.municipality, district, state, address.postcode, address.country].filter(Boolean).join(', ');
          if (settlement || district || address.municipality) {
            let parkingCity: string | undefined;
            const target = district ?? settlement ?? address.municipality?.trim();
            if (target) {
              const matches = await this.api.searchCities(target);
              parkingCity = matches.find(item => item.name.toLowerCase() === target.toLowerCase())?.name
                ?? matches.find(item => item.name.toLowerCase().startsWith(target.toLowerCase()))?.name;
            }
            parkingCity ??= district ?? address.municipality?.trim() ?? settlement;
            if (!parkingCity) throw new Error('No city could be resolved from the GPS result.');
            this.cityText.set(parkingCity);
            this.selectedCity.set({ name: parkingCity, state });
            this.locationReview.set(`Address: ${fullAddress}. Parking city: ${parkingCity}.`);
            this.gpsAddress.set(fullAddress);
          } else {
            this.cityText.set(''); this.selectedCity.set(null);
            this.locationReview.set('Could not identify a city from GPS. Search and choose the correct city below.');
          }
        }
        this.citySuggestions.set([]); this.showCitySuggestions.set(false);
      }).catch(() => {
        this.cityText.set(''); this.selectedCity.set(null); this.citySuggestions.set([]); this.showCitySuggestions.set(true);
        this.locationReview.set('Could not identify a city from GPS. Search and choose the correct city below.');
      }).finally(() => this.gpsBusy.set(false));
    }, err => {
      this.gpsBusy.set(false);
      this.locationError.set(err.code === err.PERMISSION_DENIED ? 'Location permission was not granted. You can choose a city manually.' : 'Could not get your location. Choose a city manually.');
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }

  chooseCity(): void {
    const name = this.cityText().trim();
    if (name.length < 2) { this.locationError.set('Enter a city name to continue.'); return; }
    const selected = this.selectedCity();
    if (!selected || selected.name.toLowerCase() !== name.toLowerCase()) {
      this.locationError.set('Choose a city from the search results.'); return;
    }
    const gps = this.pendingGps();
    this.locationReview.set('');
    this.setLocation({
      name: selected.name, state: selected.state,
      lat: gps?.lat, lng: gps?.lng, source: gps ? 'gps' : 'manual', label: selected.name,
      address: gps ? this.gpsAddress() || undefined : undefined
    });
  }

  onCityInput(value: string): void {
    this.citySearchRequest++;
    this.citySearchBusy.set(false);
    this.cityText.set(value);
    this.selectedCity.set(null);
    this.locationReview.set('');
    this.showCitySuggestions.set(true);
    if (this.citySearchTimer) clearTimeout(this.citySearchTimer);
    const query = value.trim();
    if (!query) { void this.loadCitySuggestions(''); return; }
    this.citySuggestions.set([]);
    if (query.length < 2) return;
    this.citySearchTimer = setTimeout(() => void this.loadCitySuggestions(query), 500);
  }

  selectCity(city: CitySuggestion): void {
    if (this.citySearchTimer) clearTimeout(this.citySearchTimer);
    this.citySearchRequest++;
    this.cityText.set(city.name);
    this.selectedCity.set(city);
    this.citySuggestions.set([]);
    this.showCitySuggestions.set(false);
    this.locationError.set('');
  }

  private async loadCitySuggestions(query: string): Promise<void> {
    const request = ++this.citySearchRequest;
    this.citySearchBusy.set(true);
    try {
      const cities = await this.api.searchCities(query);
      if (request === this.citySearchRequest) {
        this.citySuggestions.set(cities);
      }
    } catch {
      if (request === this.citySearchRequest) {
        this.citySuggestions.set([]);
        this.locationError.set(apiError(new Error('City directory unavailable. Check your connection and try again.')));
      }
    } finally {
      if (request === this.citySearchRequest) this.citySearchBusy.set(false);
    }
  }

  selectTypeFilter(val: 'all' | VehicleKind): void {
    this.typeFilter.set(val);
    if (val !== 'all') this.vehicleKind.set(val);
    this.typeMenuOpen.set(false);
  }

  typeFilterLabel(): string {
    const f = this.typeFilter();
    return f === 'all' ? 'All types' : this.kindLabels[f];
  }

  totalAvailable(agency: ParkingAgency): number {
    return this.kinds.reduce((sum, k) => sum + this.availability(agency, k).available, 0);
  }

  minHourlyRate(agency: ParkingAgency): number {
    const rates = this.kinds
      .filter(k => this.availability(agency, k).total > 0)
      .map(k => this.availability(agency, k).hourlyRate);
    return rates.length ? Math.min(...rates) : 0;
  }

  filteredAgencies = computed(() => {
    const f = this.typeFilter();
    const list = this.agencies();
    if (f === 'all') return list;
    return list.filter(a => this.availability(a, f).total > 0);
  });

  async searchIfMatched(q: string): Promise<boolean> {
    const term = q.trim().toLowerCase();
    const loaded = this.agencies();
    if (loaded.length > 0) {
      const local = loaded.filter(a =>
        `${a.name} ${a.city} ${a.address} ${a.description}`.toLowerCase().includes(term));
      if (local.length > 0) {
        this.agencies.set(local);
        return true;
      }
      return false;
    }
    const loc = this.location();
    if (!loc) return false;
    try {
      const result = await this.api.search({
        query: q.trim(), city: loc.source === 'manual' ? loc.name : undefined,
        latitude: loc.lat, longitude: loc.lng, vehicleKind: this.vehicleKind()
      });
      const valid = result.filter(a => this.isValidParkingAgency(a));
      if (!valid.length) return false;
      this.agencies.set(valid);
      return true;
    } catch {
      return false;
    }
  }

  async search(): Promise<void> {
    const loc = this.location(); if (!loc) { this.locationPrompt.set(true); return; }
    this.loading.set(true); this.error.set(''); this.selectedId.set(null);
    try {
      const result = await this.api.search({
        query: this.query().trim(), city: loc.source === 'manual' ? loc.name : undefined,
        latitude: loc.lat, longitude: loc.lng, vehicleKind: this.typeFilter() === 'all' ? undefined : this.typeFilter() as VehicleKind
      });
      this.agencies.set(result.filter(a => this.isValidParkingAgency(a)));
    } catch (e) { this.agencies.set([]); this.error.set(apiError(e)); }
    finally { this.loading.set(false); }
  }

  private isValidParkingAgency(a: ParkingAgency): boolean {
    const hasLocation = !!a.city?.trim() && !!a.address?.trim() && a.city !== 'Pending setup' && a.address !== 'Pending setup';
    const totalSlots = VEHICLE_KINDS.reduce((sum, k) => sum + (a.vehicles[k]?.total ?? 0), 0);
    return hasLocation && totalSlots > 0;
  }

  parkedDuration(entryAt?: string | null): string {
    if (!entryAt) return '';
    const mins = Math.max(0, Math.floor((this.nowMs() - Date.parse(entryAt)) / 60000));
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return hrs > 0 ? `${hrs}h ${rem}m` : `${mins}m`;
  }

  billForBooking(booking: ParkingBooking): Bill | null {
    if (booking.status !== 'Completed') return null;
    const bookedAt = Date.parse(booking.bookedAt);
    const expiresAt = Date.parse(booking.expiresAt);
    return this.userBills()
      .filter(b => b.agencyId === booking.agencyId && b.vehicleNo.toUpperCase() === booking.vehicleNo.toUpperCase()
        && b.entryMs >= bookedAt - 60_000 && b.entryMs <= expiresAt + 60_000)
      .sort((a, b) => Math.abs(a.entryMs - bookedAt) - Math.abs(b.entryMs - bookedAt))[0] ?? null;
  }

  isVehicleBooked(vehicleNo: string): boolean {
    return this.activeBookedVehicleNos().has(vehicleNo.toUpperCase());
  }

  onSelectBookingVehicle(vehicleNo: string): void {
    const match = this.registeredVehicles().find(v => v.vehicleNo === vehicleNo.toUpperCase());
    if (!match) return;
    this.vehicleNo.set(match.vehicleNo);
    this.vehicleKind.set(match.kind);
    this.vehicleMenuOpen.set(false);
  }

  toggleVehicleMenu(): void { this.vehicleMenuOpen.update(open => !open); }

  private toVehicleKind(kind: string): VehicleKind {
    const normalized = kind.toLowerCase();
    return normalized === 'bike' || normalized === 'heavy' ? normalized : 'car';
  }

  async openDetails(agency: ParkingAgency): Promise<void> {
    this.selectedId.set(agency.id);
    if (!this.profileComplete()) void this.loadProfile();
    void this.loadBookings();
    const loc = this.location();
    try {
      const full = await this.api.details(agency.id, loc?.lat, loc?.lng);
      this.agencies.update(list => list.map(a => a.id === full.id ? full : a));
    } catch (e) { this.error.set(apiError(e)); }
  }

  async book(agency: ParkingAgency): Promise<void> {
    if (!this.profile()) await this.loadProfile();
    if (!this.profileComplete()) {
      this.snack.open('Add your driving license and vehicle in Info before booking.', 'Dismiss', { duration: 4000 });
      return;
    }
    const target = this.selectedBookVehicle();
    if (!target || this.isVehicleBooked(target.vehicleNo)) {
      this.snack.open('Booking failed: all your vehicles already have active reservations.', 'Dismiss', { duration: 4500 });
      return;
    }
    this.bookingBusy.set(true);
    try {
      const token = this.session()?.apiToken;
      if (!token) throw new Error('Please sign in again to book a space.');
      const booking = await this.api.book(token, { agencyId: agency.id, vehicleNo: target.vehicleNo, kind: target.kind });
      this.bookings.update(list => [booking, ...list.filter(x => x.id !== booking.id)]);
      this.selectedId.set(null);
      this.snack.open(`Booking successful: Slot ${booking.slotNo} at ${booking.agencyName} is reserved for ${booking.vehicleNo}.`, 'Dismiss', { duration: 5000 });
      await this.search();
    } catch (e) {
      this.snack.open(`Booking failed: ${apiError(e)}`, 'Dismiss', { duration: 5000 });
    }
    finally { this.bookingBusy.set(false); }
  }

  async cancel(booking: ParkingBooking): Promise<void> {
    try {
      const token = this.session()?.apiToken;
      if (!token) throw new Error('Please sign in again to manage bookings.');
      await this.api.cancelBooking(token, booking.id);
      this.bookings.update(list => list.map(b => b.id === booking.id ? { ...b, status: 'Cancelled' } : b));
      await this.search();
    } catch (e) { this.snack.open(apiError(e), 'Dismiss', { duration: 4000 }); }
  }

  private setLocation(loc: UserLocation): void {
    this.location.set(loc); this.pendingGps.set(null); this.locationPrompt.set(false); this.cityText.set(loc.name);
    this.saveLocation(loc);
    void this.search();
  }

  private loadSavedLocation(): Omit<UserLocation, 'lat' | 'lng' | 'source'> | null {
    try {
      const raw = localStorage.getItem(LOCATION_STORAGE_KEY);
      if (!raw) return null;
      const value = JSON.parse(raw) as StoredLocation | { location?: UserLocation; savedAt?: number };
      const savedAt = value.savedAt;
      const legacy = 'location' in value ? value.location : undefined;
      const name = legacy?.name ?? ('name' in value ? value.name : undefined);
      const state = legacy?.state ?? ('state' in value ? value.state : undefined);
      const label = legacy?.label ?? ('label' in value ? value.label : undefined);
      const address = legacy?.address ?? ('address' in value ? value.address : undefined);
      if (typeof savedAt !== 'number' || !name || !state || !label) return null;
      if (Date.now() - savedAt > LOCATION_TTL_MS) { localStorage.removeItem(LOCATION_STORAGE_KEY); return null; }
      return { name, state, label, address };
    } catch { return null; }
  }

  private saveLocation(loc: UserLocation): void {
    try {
      const saved: StoredLocation = { name: loc.name, state: loc.state, label: loc.label, address: loc.address, savedAt: Date.now() };
      localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(saved));
    } catch { /* The active selection still works when browser storage is unavailable. */ }
  }

}
