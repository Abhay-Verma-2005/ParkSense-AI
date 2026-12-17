import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { AuthService } from '../../core/auth';
import { Logo } from '../../shared/logo';

type Mode = 'agency-login' | 'agency-signup' | 'user-login' | 'user-signup';

@Component({
  selector: 'app-auth-page',
  imports: [ReactiveFormsModule, RouterLink, MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule, MatProgressSpinnerModule, Logo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auth-page.component.html',
  styleUrl: './auth-page.component.scss',
})
export class AuthPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly mode = inject(ActivatedRoute).snapshot.data['mode'] as Mode;
  readonly isUser = this.mode.startsWith('user');
  readonly show = signal(false); readonly busy = signal(false); readonly error = signal('');

  private readonly all: Record<string, { label: string; error: string; secret?: boolean; type?: string; numeric?: boolean; max?: number; v?: unknown[] }> = {
    id: { label: this.isUser ? 'Username' : 'Agency ID', error: 'Use 3 or more letters or digits.', v: [Validators.required, Validators.pattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,31}$/)] },
    name: { label: this.isUser ? 'Full name' : 'Agency name', error: 'Enter at least 2 characters.', v: [Validators.required, Validators.minLength(2)] },
    ownerName: { label: 'Agency owner name', error: 'Enter the owner name.', v: [Validators.required, Validators.minLength(2)] },
    phone: { label: 'Phone number', error: 'Enter a 10-digit number.', numeric: true, max: 10, v: [Validators.required, Validators.pattern(/^\d{10}$/)] },
    age: { label: 'Age', error: 'Enter age (18–100).', type: 'number', numeric: true, v: [Validators.required, Validators.min(18), Validators.max(100)] },
    password: { label: 'Password', error: 'Use at least 8 characters.', secret: true, v: [Validators.required, Validators.minLength(8)] },
    confirmPassword: { label: 'Confirm password', error: 'Re-enter your password (min 8 chars).', secret: true, v: [Validators.required, Validators.minLength(8)] },
  };
  private readonly names = ({
    'agency-login': ['id', 'password'], 'user-login': ['id', 'password'],
    'agency-signup': ['id', 'name', 'ownerName', 'phone', 'password', 'confirmPassword'],
    'user-signup': ['id', 'name', 'phone', 'age', 'password', 'confirmPassword'],
  } as Record<Mode, string[]>)[this.mode];
  readonly fields = this.names.map(n => ({ name: n, ...this.all[n] }));
  readonly form = this.fb.group(Object.fromEntries(this.names.map(n => [n, ['', this.all[n].v as never]])));

  readonly title = { 'agency-login': 'Agency login', 'agency-signup': 'Register your agency', 'user-login': 'User login', 'user-signup': 'Create your account' }[this.mode];
  readonly sub = {
    'agency-login': 'Sign in to manage your vehicles, slots, pricing and bills.', 'agency-signup': 'Create your agency account first — add slots, pricing and address after signing in.',
    'user-login': 'Review your parking bills.', 'user-signup': 'Create your account with your name, phone and age. Add vehicles after signing in.',
  }[this.mode];
  readonly cta = { 'agency-login': 'Log in', 'agency-signup': 'Create agency', 'user-login': 'Log in', 'user-signup': 'Create account' }[this.mode];

  async submit(): Promise<void> {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue() as Record<string, string>;
    if ((this.mode === 'agency-signup' || this.mode === 'user-signup') && v['password'] !== v['confirmPassword']) {
      this.error.set('Passwords do not match.');
      return;
    }
    this.busy.set(true); this.error.set('');
    try {
      const err = await ({
        'agency-login': () => this.auth.loginAgency(v['id'], v['password']),
        'user-login': () => this.auth.loginUser(v['id'], v['password']),
        'agency-signup': () => this.auth.signupAgency({ id: v['id'], name: v['name'], ownerName: v['ownerName'], phone: v['phone'], password: v['password'] }),
        'user-signup': () => this.auth.signupUser({ id: v['id'], name: v['name'], phone: v['phone'], age: v['age'], password: v['password'] }),
      }[this.mode])();
      if (err) this.error.set(err); else this.router.navigate([this.isUser ? '/user' : '/agency']);
    } finally { this.busy.set(false); }
  }
}
