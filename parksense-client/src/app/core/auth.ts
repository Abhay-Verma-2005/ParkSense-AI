import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { BackendStore } from './backend-store';
import { ParkingApi, apiError } from './parking-api';
import { Session, VehicleKind } from './models';
import shell from './shell.json';

const SKEY = 'parksense.session';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly store = inject(BackendStore);
  private readonly router = inject(Router);
  private readonly api = inject(ParkingApi);
  readonly session = signal<Session | null>(this.load());
  readonly agency = computed(() => { const s = this.session(); return s?.role === 'agency' ? this.store.agency(s.id) : undefined; });
  readonly driver = computed(() => { const s = this.session(); return s?.role === 'user' ? this.store.driver(s.id) : undefined; });
  readonly ready: Promise<void>;

  constructor() { this.ready = Promise.resolve(); }

  private load(): Session | null {
    try {
      const session = JSON.parse(sessionStorage.getItem(SKEY) ?? 'null') as Session | null;
      return session?.apiToken ? session : null;
    } catch { return null; }
  }
  private set(session: Session | null): void {
    this.session.set(session);
    if (session) sessionStorage.setItem(SKEY, JSON.stringify(session));
    else sessionStorage.removeItem(SKEY);
  }
  private async accept(response: Awaited<ReturnType<ParkingApi['loginUser']>>, role: Session['role']): Promise<void> {
    const session: Session = { role, id: response.session.id, name: response.session.name, apiToken: response.token };
    this.set(session);
  }

  async loginAgency(id: string, password: string): Promise<string | null> {
    try { await this.accept(await this.api.loginAgency(id.trim().toLowerCase(), password), 'agency'); return null; }
    catch (error) { this.set(null); return apiError(error); }
  }
  async loginUser(id: string, password: string): Promise<string | null> {
    try { await this.accept(await this.api.loginUser(id.trim().toLowerCase(), password), 'user'); return null; }
    catch (error) { this.set(null); return apiError(error); }
  }
  async signupAgency(f: { id?: string; name: string; ownerName: string; phone: string; password: string }): Promise<string | null> {
    try {
      const response = await this.api.signupAgency({ id: f.id?.trim().toLowerCase() || undefined, name: f.name.trim(), ownerName: f.ownerName.trim(), phone: f.phone.trim(),
        password: f.password, city: '', address: '', latitude: null, longitude: null, car: 0, bike: 0, heavy: 0 });
      await this.accept(response, 'agency');
      return null;
    } catch (error) { this.set(null); return apiError(error); }
  }
  async signupUser(f: { id: string; name: string; phone: string; age: string; password: string }): Promise<string | null> {
    try {
      const response = await this.api.signupUser({ id: f.id.trim().toLowerCase(), name: f.name.trim(), phone: f.phone.trim(),
        age: Number(f.age), vehicleNo: '', password: f.password });
      await this.accept(response, 'user');
      return null;
    } catch (error) { this.set(null); return apiError(error); }
  }
  async updateUserProfile(patch: { name: string; phone: string; age: number; drivingLicenseNo?: string; vehicleNos: string[]; vehicles?: { number: string; kind: VehicleKind }[]; password?: string }): Promise<void> {
    const session = this.session();
    if (!session?.apiToken || session.role !== 'user') throw new Error('Please sign in again.');
    await this.store.updateDriver(session.apiToken, { name: patch.name.trim(), phone: patch.phone.trim(), age: patch.age, drivingLicenseNo: patch.drivingLicenseNo?.trim() ?? '', password: patch.password });
    const current = this.driver()?.vehicles ?? (this.driver()?.vehicleNos ?? []).map(v => ({ vehicleNo: v, kind: 'car' as VehicleKind }));
    const nextList = (patch.vehicles ?? patch.vehicleNos.map(v => ({ number: v, kind: 'car' as VehicleKind })))
      .map(v => ({ number: v.number.trim().toUpperCase(), kind: v.kind }))
      .filter(v => Boolean(v.number));
    for (const cur of current) {
      const match = nextList.find(n => n.number === cur.vehicleNo);
      if (!match || match.kind !== cur.kind) await this.store.removeVehicle(session.apiToken, cur.vehicleNo);
    }
    for (const next of nextList) {
      const existing = current.find(c => c.vehicleNo === next.number);
      if (!existing || existing.kind !== next.kind) await this.store.addVehicle(session.apiToken, next.number, next.kind);
    }
    this.set({ ...session, name: patch.name.trim() });
  }
  async updateAgencyAccount(patch: {
    name: string; ownerName: string; phone: string; city: string; address: string; lat: number | null; lng: number | null;
    slots: { bike: number; car: number; heavy: number }; rates: { bike: number; car: number; heavy: number }; password?: string;
    overtimeLimitHrs: number; overtimeCharge: number;
  }): Promise<void> {
    const session = this.session();
    if (!session?.apiToken || session.role !== 'agency') throw new Error('Please sign in again.');
    const agency = this.agency();
    await this.store.updateAgency(session.apiToken, { name: patch.name.trim(), ownerName: patch.ownerName.trim(), phone: patch.phone.trim(),
      description: agency?.description ?? '', city: patch.city.trim(), address: patch.address.trim(), lat: patch.lat, lng: patch.lng,
      slots: patch.slots, rates: patch.rates, overtimeLimitHrs: patch.overtimeLimitHrs, overtimeCharge: patch.overtimeCharge, password: patch.password });
    this.set({ ...session, name: patch.name.trim() });
  }
  logout(): void {
    const role = this.session()?.role;
    this.set(null);
    this.router.navigate([role === 'user' ? '/user/login' : '/agency/login']);
  }
}

export const agencyGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService), router = inject(Router); await auth.ready;
  const session = auth.session(), role = route.data['role'], permission = route.data['permission'];
  const allowed = role === 'agency' && typeof permission === 'string'
    && shell.permissions.agency.includes(permission as typeof shell.permissions.agency[number]);
  return session?.role === role && allowed ? true : router.createUrlTree(['/agency/login']);
};
export const userGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService), router = inject(Router); await auth.ready;
  const session = auth.session(), role = route.data['role'], permission = route.data['permission'];
  const allowed = role === 'user' && typeof permission === 'string'
    && shell.permissions.user.includes(permission as typeof shell.permissions.user[number]);
  return session?.role === role && allowed ? true : router.createUrlTree(['/user/login']);
};
