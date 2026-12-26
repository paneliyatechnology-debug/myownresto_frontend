import { SiteLogo } from '../components/SiteLogo';
import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { ArrowUpRight, Eye, EyeSlash, LockKey, type Icon } from '@phosphor-icons/react';
import './auth.css';

export function AuthLayout({ signup = false, children }: { signup?: boolean; children: ReactNode }) {
  const artwork = signup ? "/signup-art" : "/login-art";
  return (
    <div className={signup ? 'auth-site auth-signup' : 'auth-site'}>
      <header>
        <div className="auth-bar">
          <SiteLogo />
          <div>
            <span>{signup ? 'Already have an account?' : 'New to MyOwnResto?'}</span>
            <a href={signup ? '/login' : '/signup'}>
              {signup ? 'Sign in' : 'Create account'} <ArrowUpRight weight="bold" size={16} />
            </a>
          </div>
        </div>
      </header>
      <main id={signup ? 'create-account' : undefined}>
        <picture>
          <source media="(max-width: 859px)" srcSet={artwork + "-sm.webp"} />
          <img loading={signup ? "lazy" : "eager"} src={artwork + ".webp"} width="1050" height="840" alt="" />
        </picture>
        <section aria-labelledby="auth-title">
          <div className="auth-kicker">{signup ? 'Business setup' : 'Team sign in'}</div>
          <h1 id="auth-title">{signup ? <>Create <em>account</em></> : <>Welcome <em>back.</em></>}</h1>
          <p>{signup ? 'Set up your business and owner login.' : 'Use your registered email or mobile and staff PIN. +91 is optional.'}</p>
          {children}
        </section>
      </main>
    </div>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; icon: Icon };
export function AuthField({ label, icon: FieldIcon, children, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <div>
        <FieldIcon aria-hidden size={19} />
        <input {...input} id={id} />
        {children}
      </div>
    </div>
  );
}

export function PinField({ signup, value, onChange }: {
  signup?: boolean; value: string; onChange: (pin: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  const Toggle = visible ? EyeSlash : Eye;
  return (
    <AuthField label={signup ? 'Create a PIN' : 'Staff PIN'} icon={LockKey} required
      type={visible ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'}
      value={value} placeholder="4–6 digit PIN" inputMode="numeric"
      onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}>
      <button type="button" aria-label={visible ? 'Hide PIN' : 'Show PIN'} onClick={() => setVisible(!visible)}>
        <Toggle size={20} />
      </button>
    </AuthField>
  );
}
