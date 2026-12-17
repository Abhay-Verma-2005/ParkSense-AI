import { Routes } from '@angular/router';
import { agencyGuard, userGuard } from './core/auth';
import shell from './core/shell.json';

const auth = (mode: string, title: string) => ({
  path: '',
  title,
  data: { mode },
  loadComponent: () => import('./components/auth/auth-page.component').then(m => m.AuthPage),
});

export const routes: Routes = [
  { path: '', title: 'ParkSense — Park with sense', loadComponent: () => import('./components/home/home/home.component').then(m => m.Home) },
  { ...auth('agency-login', 'Agency login · ParkSense'), path: 'agency/login' },
  { ...auth('agency-signup', 'Register your agency · ParkSense'), path: 'agency/signup' },
  { path: 'login', redirectTo: 'agency/login', pathMatch: 'full' },
  { path: 'signup', redirectTo: 'agency/signup', pathMatch: 'full' },
  { ...auth('user-login', 'User login · ParkSense'), path: 'user/login' },
  { ...auth('user-signup', 'Create a user account · ParkSense'), path: 'user/signup' },
  {
    path: 'agency',
    canActivate: [agencyGuard],
    data: shell.routes.agency,
    loadComponent: () => import('./components/agency/shell/agency-shell.component').then(m => m.AgencyShell),
    children: [
      { path: '', title: 'Overview · ParkSense', loadComponent: () => import('./components/agency/overview/overview.component').then(m => m.Overview) },
      { path: 'vehicles', canActivate: [agencyGuard], title: 'Vehicles · ParkSense', data: { role: shell.routes.agency.role, permission: shell.routes.agency.children.vehicles }, loadComponent: () => import('./components/agency/vehicles/vehicles.component').then(m => m.Vehicles) },
      { path: 'slots', canActivate: [agencyGuard], title: 'Slots · ParkSense', data: { role: shell.routes.agency.role, permission: shell.routes.agency.children.slots }, loadComponent: () => import('./components/agency/slots/slots.component').then(m => m.Slots) },
      { path: 'pricing', canActivate: [agencyGuard], title: 'Pricing · ParkSense', data: { role: shell.routes.agency.role, permission: shell.routes.agency.children.pricing }, loadComponent: () => import('./components/agency/pricing/pricing.component').then(m => m.Pricing) },
      { path: 'billing', canActivate: [agencyGuard], title: 'Billing · ParkSense', data: { role: shell.routes.agency.role, permission: shell.routes.agency.children.billing }, loadComponent: () => import('./components/agency/billing/billing.component').then(m => m.Billing) },
      { path: 'profile', canActivate: [agencyGuard], title: 'Agency Info · ParkSense', data: { role: shell.routes.agency.role, permission: shell.routes.agency.children.profile }, loadComponent: () => import('./components/agency/profile/agency-profile.component').then(m => m.AgencyProfile) },
      { path: 'assistant', canActivate: [agencyGuard], title: 'Assistant · ParkSense', data: { role: shell.routes.agency.role, permission: shell.routes.agency.children.assistant }, loadComponent: () => import('./components/agency/assistant/assistant.component').then(m => m.Assistant) },
    ],
  },
  { path: 'user', canActivate: [userGuard], data: shell.routes.user, title: 'My bills · ParkSense', loadComponent: () => import('./components/user/portal/user-portal.component').then(m => m.UserPortal) },
  { path: '**', redirectTo: '' },
];
