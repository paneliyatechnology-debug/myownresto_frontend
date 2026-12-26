import { desktopApp } from '../services/desktop';
import { requestLoginAlerts } from '../services/loginAlerts';
import { ArrowRight, User } from '@phosphor-icons/react';
import { AuthLayout, AuthField, PinField } from './AuthLayout';
import { useState, type FormEvent } from 'react';
import { apiFetch, setSession, type SessionUser } from '../api/client';

export function LoginPage({ onLogin }: { onLogin: (user: SessionUser) => void }) {
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (loading) return;
    const value = phone.trim();
    const email = value.includes('@');
    const identifier = email ? value.toLowerCase() : value.replace(/[\s()-]/g, '');
    if (email ? value.length > 254 || value.includes('..') || !/^[^@\s.](?:[^@\s]*[^@\s.])?@[^@\s.]+(?:\.[^@\s.]+)+$/.test(value)
              : !/^\+?[1-9]\d{7,14}$/.test(identifier)) {
      setError('Enter your registered email address or mobile number.');
      return;
    }
    if (!/^\d{4,6}$/.test(pin)) {
      setError('Enter your 4–6 digit PIN.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<{ accessToken: string; refreshToken?: string; user: SessionUser }>(
        '/api/v1/auth/phone-pin-login',
        { method: 'POST', body: JSON.stringify({ phone: identifier, pin }) },
      );
      setSession(result.accessToken, result.user, result.refreshToken);
      try { if(result.user.role!=='qr_display')requestLoginAlerts(result.user); } catch { /* Browser policy must never block sign-in. */ }
      onLogin(result.user);
    } catch (err) {
      if (desktopApp && err instanceof TypeError && /fetch|network/i.test(err.message)) {
        setError(`Could not connect to ${location.host}. Check the POS server, Wi-Fi and certificate. Contact your POS administrator if the server address changed.`);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <form onSubmit={submit}>
        <AuthField label="Email or mobile number" icon={User} required type="text" maxLength={254} autoCapitalize="none" spellCheck={false}
          autoComplete="username" inputMode="email" value={phone} placeholder="name@example.com or 98765 43210"
          onChange={e => setPhone(e.target.value)} />
        <PinField value={pin} onChange={setPin} />
        {error && <p role="alert">{error}</p>}
        <button disabled={loading} type="submit">
          {loading ? 'Signing in…' : 'Sign in to workspace'} <ArrowRight size={19} weight="bold" />
        </button>
      </form>
      <p className="auth-help">Need a PIN reset? Contact your administrator.</p>
    </AuthLayout>
  );
}
