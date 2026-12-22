import React from 'react';
import { Lock, ArrowLeft } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/context/RouterContext';
import { useAuth } from '@/context/AuthContext';
import { getDefaultRouteForRole } from '@/lib/permissions';

const FEATURE_LABELS: Record<string, string> = {
  attendance: 'Attendance Management',
  'page.attendance.punches': 'Attendance Management',
  'page.clients.directory': 'Clients & CRM Directory',
  'capability.client_khata': 'Client Khata',
  'page.services.catalogue': 'Services Catalogue',
  'page.packages.catalogue': 'Packages Catalogue',
  'page.inventory.stock': 'Inventory Management',
  'page.staff.directory': 'Staff Directory',
};

export const LockedFeaturePage: React.FC<{ featureName?: string }> = ({ featureName = 'This feature' }) => {
  const { user } = useAuth();
  const { navigate } = useRouter();
  const readableFeatureName = FEATURE_LABELS[featureName] || featureName
    .replace(/^page\.|^capability\.|^report\./, '')
    .split('.').join(' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
  return <div className="py-12 flex items-center justify-center"><Card padding="lg" className="max-w-xl w-full text-center space-y-5">
    <div className="w-14 h-14 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center mx-auto text-slate-500"><Lock className="w-7 h-7" /></div>
    <div><span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200">Feature Locked</span><h2 className="text-xl font-bold text-slate-900 mt-3">{readableFeatureName}</h2><p className="text-sm text-slate-600 mt-2">This feature is not included in your current subscription plan. Upgrade your plan to unlock access to {readableFeatureName} and its related features.</p><p className="text-xs text-slate-500 mt-1">Contact your administrator to explore available subscription plans.</p></div>
    <Button variant="default" size="md" leftIcon={<ArrowLeft className="w-4 h-4" />} onClick={() => navigate(user ? getDefaultRouteForRole(user.role) : '/')}>Back to Dashboard</Button>
  </Card></div>;
};
