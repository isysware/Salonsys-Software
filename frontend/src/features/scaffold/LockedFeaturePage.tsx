import React from 'react';
import { Lock, ArrowLeft } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/context/RouterContext';
import { useAuth } from '@/context/AuthContext';
import { getDefaultRouteForRole } from '@/lib/permissions';

export const LockedFeaturePage: React.FC<{ featureName?: string }> = ({ featureName = 'This feature' }) => {
  const { user } = useAuth();
  const { navigate } = useRouter();
  return <div className="py-12 flex items-center justify-center"><Card padding="lg" className="max-w-xl w-full text-center space-y-5">
    <div className="w-14 h-14 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center mx-auto text-slate-500"><Lock className="w-7 h-7" /></div>
    <div><span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200">Feature Locked</span><h2 className="text-xl font-bold text-slate-900 mt-3">{featureName}</h2><p className="text-sm text-slate-600 mt-2">This feature is not included in your current plan.</p><p className="text-xs text-slate-500 mt-1">Contact your administrator to review the salon subscription plan.</p></div>
    <Button variant="default" size="md" leftIcon={<ArrowLeft className="w-4 h-4" />} onClick={() => navigate(user ? getDefaultRouteForRole(user.role) : '/')}>Back to Dashboard</Button>
  </Card></div>;
};
