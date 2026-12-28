import React, { useEffect, useRef } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { getSubscriptionExpiryWarning } from './features/dashboard/SubscriptionExpiryBanner';
import { RouterProvider } from './context/RouterContext';
import { ToastProvider, toast, useToast } from './context/ToastContext';
import { AppRouter } from './app/AppRouter';

function GlobalValidationHandler() {
  useEffect(() => {
    let lastToastTime = 0;
    const handleInvalid = (e: Event) => {
      // Prevent browser default HTML5 validation tooltip bubble
      e.preventDefault();

      const target = e.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      if (!target) return;

      // Throttle rapid consecutive invalid events on submit
      const now = Date.now();
      if (now - lastToastTime < 500) return;
      lastToastTime = now;

      // Extract a clean label
      const label = target.labels?.[0]?.textContent || target.getAttribute('placeholder') || target.getAttribute('aria-label') || target.name || '';
      const cleanLabel = label.replace(/[*:]/g, '').trim();

      let msg = target.validationMessage || 'Please fill in this required field';
      if (target.validity.valueMissing) {
        msg = cleanLabel ? `Please enter ${cleanLabel}` : 'Please fill in this required field';
      } else if (target.validity.typeMismatch && target.type === 'email') {
        msg = 'Please enter a valid email address';
      } else if (target.validity.rangeUnderflow) {
        msg = `Value must be at least ${target.getAttribute('min')}`;
      } else if (target.validity.rangeOverflow) {
        msg = `Value cannot exceed ${target.getAttribute('max')}`;
      } else if (target.validity.tooShort) {
        msg = `Text must be at least ${target.getAttribute('minlength')} characters`;
      }

      toast.error(msg);
      target.focus();
    };

    window.addEventListener('invalid', handleInvalid, true);
    return () => {
      window.removeEventListener('invalid', handleInvalid, true);
    };
  }, []);

  return null;
}

function SubscriptionExpiryNotifier() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const notifiedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!user) {
      notifiedKeyRef.current = null;
      return;
    }

    const warning = getSubscriptionExpiryWarning(user);
    if (!warning) return;

    const { daysLeft, endRaw, subscriptionStatus } = warning;
    const key = `${user.id}:${subscriptionStatus}:${endRaw}`;
    if (notifiedKeyRef.current === key) return;
    notifiedKeyRef.current = key;

    const message =
      daysLeft === 0
        ? 'Your subscription expires today. Please renew to avoid service interruption.'
        : `Your subscription expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}. Please renew soon.`;

    showToast('warning', message, 'Expiry Ending Soon', 6000);
  }, [user, showToast]);

  return null;
}

export default function App() {
  return (
    <ToastProvider>
      <GlobalValidationHandler />
      <AuthProvider>
        <SubscriptionExpiryNotifier />
        <RouterProvider>
          <AppRouter />
        </RouterProvider>
      </AuthProvider>
    </ToastProvider>
  );
}

