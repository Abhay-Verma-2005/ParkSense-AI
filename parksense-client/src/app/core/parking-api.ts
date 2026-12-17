import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ParkingAgency, ParkingBooking, VehicleKind } from './models';

const apiRoot = ((window as Window & { PARKSENSE_API_URL?: string }).PARKSENSE_API_URL ?? 'http://localhost:5050').replace(/\/$/, '') + '/api';

export interface ApiSession { token: string; expiresAt: string; session: { role: 'agency' | 'user'; id: string; name: string } }
export interface DriverProfile { id: string; name: string; phone: string; age: number; drivingLicenseNo?: string; vehicleNos: string[]; vehicles?: { vehicleNo: string; kind: string }[] }
export interface BookingProfileStatus { hasDrivingLicense: boolean; hasMobile: boolean; hasVehicle: boolean; isComplete: boolean }
export interface AgencyProfile { id: string; name: string; ownerName: string; phone: string; description: string; city: string; address: string; latitude: number | null; longitude: number | null; rating: number; reviewCount: number; slots: Record<VehicleKind, number>; rates: Record<VehicleKind, number>; overtimeLimitHrs: number; overtimeCharge: number }
export interface ApiTicket { id: number; agencyId: string; ownerName: string; vehicleNo: string; kind: string; slotNo: number; entryAt: string; exitAt: string | null }
export interface AgencyBooking { id: string; vehicleNo: string; kind: VehicleKind; slotNo: number; ownerName: string; phone: string; bookedAt: string; expiresAt: string; status: string }
export interface ApiBill { id: string; agencyId: string; agencyName: string | null; ticketId: number; ownerName: string; vehicleNo: string; kind: string; entryAt: string; exitAt: string; actualHours: number; billedHours: number; rate: number; base: number; overtimeHours: number; overtime: number; total: number; status: string; paidAt: string | null; txnId: string | null }
export interface AgencyOverview { occupancy: Record<VehicleKind, { total: number; occupied: number }>; activeVehicles: number; revenueTotal: number; revenueToday: number; unpaidBills: number; topVehicles: { vehicleNo: string; visits: number }[] }
interface ApiParkingAgency { id: string; name: string; description: string; city: string; address: string; latitude: number | null; longitude: number | null; rating: number; reviewCount: number; distanceKm: number | null; vehicles: ParkingAgency['vehicles']; overtimeLimitHrs: number; overtimeCharge: number }
export interface ParkingSearch { query?: string; city?: string; latitude?: number; longitude?: number; vehicleKind?: VehicleKind }
export interface CitySuggestion { name: string; state: string }
export interface ReverseGeocodedAddress {
  display_name: string;
  address?: {
    road?: string;
    neighbourhood?: string;
    suburb?: string;
    hamlet?: string;
    village?: string;
    town?: string;
    city?: string;
    municipality?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
    country_code?: string;
  };
}

@Injectable({ providedIn: 'root' })
export class ParkingApi {
  private readonly http = inject(HttpClient);
  private lastAddressLookupAt = 0;

  loginUser(id: string, password: string): Promise<ApiSession> {
    return firstValueFrom(this.http.post<ApiSession>(`${apiRoot}/auth/user/login`, { id, password }));
  }
  signupUser(data: { id: string; name: string; phone: string; age: number; vehicleNo: string; password: string }): Promise<ApiSession> {
    return firstValueFrom(this.http.post<ApiSession>(`${apiRoot}/auth/user/signup`, data));
  }
  loginAgency(id: string, password: string): Promise<ApiSession> {
    return firstValueFrom(this.http.post<ApiSession>(`${apiRoot}/auth/agency/login`, { id, password }));
  }
  signupAgency(data: { id?: string; name: string; ownerName: string; phone: string; city: string; address: string; latitude: number | null; longitude: number | null; car: number; bike: number; heavy: number; password: string }): Promise<ApiSession> {
    return firstValueFrom(this.http.post<ApiSession>(`${apiRoot}/auth/agency/signup`, data));
  }
  search(request: ParkingSearch): Promise<ParkingAgency[]> {
    return firstValueFrom(this.http.post<ApiParkingAgency[]>(`${apiRoot}/search/parking`, request)).then(rows => rows.map(row => this.toParkingAgency(row)));
  }
  async searchCities(query: string): Promise<CitySuggestion[]> {
    const term = query.trim();
    const fetchPage = async (page: number) => {
      const params = new URLSearchParams({ limit: term ? '100' : '5', page: String(page) });
      if (term) params.set('q', term);
      return firstValueFrom(this.http.get<unknown>(`https://lgd-json-api.vercel.app/api/cities?${params}`));
    };
    const parseRows = (payload: unknown): CitySuggestion[] => {
      const rows = Array.isArray(payload) ? payload : (payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data) ? (payload as { data: unknown[] }).data : null);
      if (!rows) throw new Error('City API returned an unexpected response.');
      return rows.map(row => {
        if (typeof row === 'string') return { name: row, state: 'India' };
        if (!row || typeof row !== 'object') return null;
        const city = row as Record<string, unknown>;
        const name = city['name'] ?? city['city'] ?? city['ulbName'];
        if (typeof name !== 'string' || !name.trim()) return null;
        const state = city['stateName'] ?? city['state'] ?? city['state_name'];
        return { name: name.trim(), state: typeof state === 'string' && state.trim() ? state.trim() : 'India' };
      }).filter((city): city is CitySuggestion => city !== null);
    };
    const firstPage = await fetchPage(1);
    const rows = [firstPage];
    const pages = term && firstPage && typeof firstPage === 'object'
      ? Math.max(1, Number((firstPage as { pagination?: { pages?: number } }).pagination?.pages) || 1)
      : 1;
    let cities = parseRows(firstPage);
    // The API's fuzzy order can put substring matches before prefix matches.
    // Scan subsequent pages in small batches until there are five prefix hits or data ends.
    const hasFivePrefixHits = () => cities.filter(city => city.name.toLocaleLowerCase().startsWith(term.toLocaleLowerCase())).length >= 5;
    for (let start = 2; term && start <= pages && !hasFivePrefixHits(); start += 4) {
      const batch = await Promise.all(Array.from({ length: Math.min(4, pages - start + 1) }, (_, index) => fetchPage(start + index)));
      rows.push(...batch);
      cities = rows.flatMap(parseRows);
    }
    const normalized = term.toLocaleLowerCase();
    return cities.sort((a, b) => {
      const rank = (name: string) => {
        const value = name.toLocaleLowerCase();
        if (value === normalized) return 0;
        if (value.startsWith(normalized)) return 1;
        return 2;
      };
      return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name) || a.state.localeCompare(b.state);
    }).slice(0, 5);
  }
  async reverseGeocodeAddress(latitude: number, longitude: number): Promise<ReverseGeocodedAddress> {
    const delay = Math.max(0, 1000 - (Date.now() - this.lastAddressLookupAt));
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    this.lastAddressLookupAt = Date.now();
    const params = new URLSearchParams({ format: 'jsonv2', lat: String(latitude), lon: String(longitude), zoom: '18', addressdetails: '1', 'accept-language': 'en' });
    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, { headers: { Accept: 'application/json' }, referrerPolicy: 'origin' });
    if (!response.ok) throw new Error(`Address lookup failed (${response.status}).`);
    return response.json() as Promise<ReverseGeocodedAddress>;
  }
  details(agencyId: string, latitude?: number, longitude?: number): Promise<ParkingAgency> {
    const query = latitude !== undefined && longitude !== undefined ? `?latitude=${latitude}&longitude=${longitude}` : '';
    return firstValueFrom(this.http.get<ApiParkingAgency>(`${apiRoot}/search/parking/${encodeURIComponent(agencyId)}${query}`)).then(row => this.toParkingAgency(row));
  }
  profile(token: string): Promise<DriverProfile> {
    return firstValueFrom(this.http.get<DriverProfile>(`${apiRoot}/user/me`, { headers: this.headers(token) }));
  }
  bookingProfileStatus(token: string): Promise<BookingProfileStatus> {
    return firstValueFrom(this.http.get<BookingProfileStatus>(`${apiRoot}/user/booking-profile-status`, { headers: this.headers(token) }));
  }
  agencyProfile(token: string): Promise<AgencyProfile> {
    return firstValueFrom(this.http.get<AgencyProfile>(`${apiRoot}/agency/me`, { headers: this.headers(token) }));
  }
  overview(token: string): Promise<AgencyOverview> {
    return firstValueFrom(this.http.get<AgencyOverview>(`${apiRoot}/agency/overview`, { headers: this.headers(token) }));
  }
  updateAgency(token: string, data: { name: string; ownerName: string; phone: string; password?: string; description: string; city: string; address: string; latitude?: number | null; longitude?: number | null; slots: Record<VehicleKind, number>; rates: Record<VehicleKind, number>; overtimeLimitHrs: number; overtimeCharge: number }): Promise<AgencyProfile> {
    return firstValueFrom(this.http.put<AgencyProfile>(`${apiRoot}/agency/me`, data, { headers: this.headers(token) }));
  }
  activeTickets(token: string): Promise<ApiTicket[]> {
    return firstValueFrom(this.http.get<ApiTicket[]>(`${apiRoot}/agency/vehicles/active`, { headers: this.headers(token) }));
  }
  agencyBookings(token: string): Promise<AgencyBooking[]> {
    return firstValueFrom(this.http.get<AgencyBooking[]>(`${apiRoot}/agency/bookings`, { headers: this.headers(token) }))
      .then(items => items.map(item => ({ ...item, kind: String(item.kind).toLowerCase() as VehicleKind })));
  }
  ticketHistory(token: string, limit = 200): Promise<ApiTicket[]> {
    return firstValueFrom(this.http.get<ApiTicket[]>(`${apiRoot}/agency/vehicles/history?limit=${limit}`, { headers: this.headers(token) }));
  }
  enterVehicle(token: string, data: { ownerName: string; vehicleNo: string; kind: VehicleKind }): Promise<ApiTicket> {
    return firstValueFrom(this.http.post<ApiTicket>(`${apiRoot}/agency/vehicles/entry`, data, { headers: this.headers(token) }));
  }
  exitVehicle(token: string, ticketId: number): Promise<ApiBill> {
    return firstValueFrom(this.http.post<ApiBill>(`${apiRoot}/agency/vehicles/${ticketId}/exit`, {}, { headers: this.headers(token) }));
  }
  agencyBills(token: string, page = 1, pageSize = 0, status?: string): Promise<ApiBill[]> {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (status) params.set('status', status);
    return firstValueFrom(this.http.get<ApiBill[]>(`${apiRoot}/agency/bills?${params}`, { headers: this.headers(token) }));
  }
  receiveBill(token: string, billId: string, method: 'Cash' | 'Digital'): Promise<ApiBill> {
    return firstValueFrom(this.http.post<ApiBill>(`${apiRoot}/agency/bills/${encodeURIComponent(billId)}/receive`, { method }, { headers: this.headers(token) }));
  }
  updateProfile(token: string, data: { name: string; phone: string; age: number; drivingLicenseNo?: string; password?: string }): Promise<DriverProfile> {
    return firstValueFrom(this.http.put<DriverProfile>(`${apiRoot}/user/me`, data, { headers: this.headers(token) }));
  }
  addVehicle(token: string, vehicleNo: string, kind: VehicleKind = 'car'): Promise<DriverProfile> {
    const apiKind = kind === 'bike' ? 'Bike' : kind === 'heavy' ? 'Heavy' : 'Car';
    return firstValueFrom(this.http.post<DriverProfile>(`${apiRoot}/user/vehicles`, { vehicleNo, kind: apiKind }, { headers: this.headers(token) }));
  }
  removeVehicle(token: string, vehicleNo: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${apiRoot}/user/vehicles/${encodeURIComponent(vehicleNo)}`, { headers: this.headers(token) }));
  }
  userBills(token: string, page = 1, pageSize = 0): Promise<ApiBill[]> {
    return firstValueFrom(this.http.get<ApiBill[]>(`${apiRoot}/user/bills?page=${page}&pageSize=${pageSize}`, { headers: this.headers(token) }));
  }
  payUserBill(token: string, billId: string): Promise<ApiBill> {
    return firstValueFrom(this.http.post<ApiBill>(`${apiRoot}/user/bills/${encodeURIComponent(billId)}/pay`, {}, { headers: this.headers(token) }));
  }
  bookings(token: string, page = 1, pageSize = 0): Promise<ParkingBooking[]> {
    return firstValueFrom(this.http.get<ParkingBooking[]>(`${apiRoot}/user/bookings?page=${page}&pageSize=${pageSize}`, { headers: this.headers(token) }))
      .then(items => items.map(item => ({ ...item, kind: String(item.kind).toLowerCase() as VehicleKind })));
  }
  book(token: string, data: { agencyId: string; vehicleNo: string; kind: VehicleKind }): Promise<ParkingBooking> {
    return firstValueFrom(this.http.post<ParkingBooking>(`${apiRoot}/user/bookings`, data, { headers: this.headers(token) }));
  }
  cancelBooking(token: string, id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${apiRoot}/user/bookings/${encodeURIComponent(id)}`, { headers: this.headers(token) }));
  }
  private toParkingAgency(a: ApiParkingAgency): ParkingAgency {
    return { id: a.id, name: a.name, description: a.description, city: a.city, address: a.address, lat: a.latitude, lng: a.longitude,
      distanceKm: a.distanceKm, rating: a.rating, reviewCount: a.reviewCount, vehicles: a.vehicles,
      overtimeLimitHrs: a.overtimeLimitHrs, overtimeCharge: a.overtimeCharge };
  }
  private headers(token: string): HttpHeaders { return new HttpHeaders({ Authorization: `Bearer ${token}` }); }
}

export function apiError(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'Cannot reach the ParkSense service. Start the backend and try again.';
    const fieldErrors = error.error?.errors as Record<string, string[] | string> | undefined;
    if (fieldErrors && typeof fieldErrors === 'object') {
      const lines = Object.entries(fieldErrors)
        .flatMap(([field, msgs]) => {
          const list = Array.isArray(msgs) ? msgs : [msgs];
          return list.filter(Boolean).map(m => (field ? `${field}: ${m}` : String(m)));
        });
      if (lines.length) return lines.join(' ');
    }
    return error.error?.detail ?? error.error?.title ?? error.error?.message ?? 'The request could not be completed.';
  }
  if (error instanceof Error) return error.message;
  return 'The request could not be completed.';
}
