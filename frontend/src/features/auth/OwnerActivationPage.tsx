import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useRouter } from '@/context/RouterContext';
import { authService } from '@/services';

export const OwnerActivationPage: React.FC = () => {
  const { currentRoute, navigate } = useRouter();
  const query = new URLSearchParams(currentRoute.split('?')[1] || '');
  const token = query.get('token') || '';
  const tenantSlug = query.get('tenant') || query.get('workspace') || '';
  const loginPath = tenantSlug ? `/login?tenant=${encodeURIComponent(tenantSlug)}` : '/login';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(token ? null : 'This activation link is invalid.');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!token) return setError('This activation link is invalid.');
    if (password.length < 10 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      return setError('Password must be at least 10 characters and include upper/lowercase, a number, and a symbol.');
    }
    if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    try {
      await authService.resetPassword(token, password);
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Activation link is expired or already used.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] flex items-center justify-center p-6">
      <form onSubmit={submit} className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-8 space-y-5">
        <h1 className="text-xl font-bold text-slate-900">Activate Salon Owner Account</h1>
        {done ? (
          <>
            <p className="text-sm text-emerald-700">Password created successfully. You can now log in to the salon portal.</p>
            <button type="button" onClick={() => navigate(loginPath)} className="w-full rounded-xl bg-[#9D2558] text-white py-3 font-semibold">Continue to Login</button>
          </>
        ) : (
          <>
            <p className="text-sm text-slate-600">Create a secure password for your salon owner account.</p>
            {error && <p className="text-sm text-rose-700 bg-rose-50 p-3 rounded-lg">{error}</p>}
            <div className="relative">
              <input aria-label="New password" type={showPassword ? 'text' : 'password'} required value={password} onChange={e => setPassword(e.target.value)} placeholder="New password" className="w-full border rounded-xl p-3 pr-11" />
              <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800">
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
            <div className="relative">
              <input aria-label="Confirm password" type={showConfirm ? 'text' : 'password'} required value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Confirm password" className="w-full border rounded-xl p-3 pr-11" />
              <button type="button" onClick={() => setShowConfirm(value => !value)} aria-label={showConfirm ? 'Hide confirmation password' : 'Show confirmation password'} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800">
                {showConfirm ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
            <button disabled={busy || !token} className="w-full rounded-xl bg-[#9D2558] text-white py-3 font-semibold disabled:opacity-50">{busy ? 'Activating…' : 'Set Password'}</button>
          </>
        )}
      </form>
    </div>
  );
};
