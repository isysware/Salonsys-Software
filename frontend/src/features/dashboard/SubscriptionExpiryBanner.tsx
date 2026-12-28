import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export interface SubscriptionExpiryWarning {
  daysLeft: number;
  endRaw: string;
  formattedDate: string;
  subscriptionStatus: string;
}

export function getSubscriptionExpiryWarning(user: unknown): SubscriptionExpiryWarning | null {
  if (!user || typeof user !== 'object') return null;
  const u = user as Record<string, any>;

  const role = String(u.role || '').toUpperCase();
  if (role !== 'SUPER_ADMIN' && role !== 'ADMIN') return null;

  const entitlement = u.entitlement || u.tenant?.entitlement;
  if (!entitlement) return null;

  const endRaw =
    entitlement.subscriptionStatus === 'TRIALING'
      ? entitlement.trialEndsAt
      : entitlement.subscriptionEndsAt;
  if (!endRaw) return null;

  const endMs = new Date(endRaw).getTime();
  if (!Number.isFinite(endMs)) return null;

  const daysLeft = Math.ceil((endMs - Date.now()) / (1000 * 60 * 60 * 24));
  if (daysLeft < 0 || daysLeft > 7) return null;

  const formattedDate = new Date(endMs).toLocaleDateString('en-PK', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return {
    daysLeft,
    endRaw: String(endRaw),
    formattedDate,
    subscriptionStatus: String(entitlement.subscriptionStatus || ''),
  };
}

export const SubscriptionExpiryBanner: React.FC = () => {
  const { user } = useAuth();
  const warning = getSubscriptionExpiryWarning(user);
  if (!warning) return null;

  const { daysLeft, formattedDate } = warning;

  const headline =
    daysLeft === 0
      ? 'Subscription Expires Today'
      : `Subscription Expiring in ${daysLeft} Day${daysLeft === 1 ? '' : 's'}`;

  const detail =
    daysLeft === 0
      ? `Your salon subscription expires today (${formattedDate}). Please complete renewal payment to avoid service interruption.`
      : `Your salon subscription is due for renewal on ${formattedDate}. Please complete payment soon to avoid service interruption.`;

  return (
    <div
      role="alert"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-300/80 bg-amber-50/95 px-4 py-3 text-amber-950 shadow-[0_4px_16px_rgba(245,158,11,0.08)]"
    >
      <div className="flex items-start sm:items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 border border-amber-200/80">
          <AlertTriangle className="h-4.5 w-4.5" />
        </div>
        <div>
          <p className="text-xs sm:text-sm font-bold text-amber-950 leading-snug">
            {headline}
          </p>
          <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
            {detail}
          </p>
        </div>
      </div>
      <span className="inline-flex items-center self-start sm:self-center shrink-0 rounded-full border border-amber-300 bg-amber-100/90 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-900">
        Renewal Required
      </span>
    </div>
  );
};
