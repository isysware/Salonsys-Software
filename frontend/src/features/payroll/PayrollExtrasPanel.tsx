import { BranchActionField } from '@/components/BranchActionField';
import { useBranchAction } from '@/hooks/useBranchAction';
import { useAuth } from '@/context/AuthContext';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { salonService } from '../../services';
import {
  MonthlyPaySummary,
  OnlineAccount,
  PayrollAdjustment,
  PayrollAdjustmentType,
  SalaryAdvance,
  StaffAllowance,
  StaffMember,
} from '../../types/salon';
import { Ban, Check, CheckCircle2, ChevronDown, Clock, Filter, Lock, Plus, RotateCcw, Search, User, Users, Wallet, X } from 'lucide-react';
import { LuxurySelect } from '@/components/ui/LuxurySelect';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

export type PayrollExtrasView = 'SUMMARY' | 'INPUTS' | 'ADVANCES';

interface Props {
  view: PayrollExtrasView;
  branchId: string;
  month: string;
  staffList: StaffMember[];
  onlineAccounts: OnlineAccount[];
  hasOpenDrawer: boolean;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

const rs = (n: number) => `Rs. ${(n || 0).toLocaleString()}`;
const input =
  'w-full text-xs rounded-xl border border-white/80 bg-white/80 hover:bg-white px-3 py-2 text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#B82E69]/20 focus:border-[#B82E69] shadow-2xs font-medium transition-all';
const card =
  'rounded-[24px] border border-white/90 bg-white/75 shadow-[0_10px_35px_rgba(35,21,29,0.035),inset_0_1.5px_2px_rgba(255,255,255,1)] overflow-hidden';
const th = 'py-3.5 px-4 text-left font-medium text-[#475569]';
const primaryBtn =
  'h-9 px-4 font-semibold gap-1.5 shadow-xs text-xs sm:text-sm bg-[#B82E69] hover:bg-[#A02358] text-white rounded-xl transition-all inline-flex items-center justify-center cursor-pointer disabled:opacity-50';

const typeBadge: Record<PayrollAdjustmentType, string> = {
  ALLOWANCE: 'bg-sky-100 text-sky-800',
  BONUS: 'bg-emerald-100 text-emerald-800',
  DEDUCTION: 'bg-rose-100 text-rose-800',
};

/**
 * Payroll inputs beside attendance/overtime (payroll.md §3.7–3.8) and the combined monthly view.
 * Every change here only affects DRAFT previews; a finalized month is locked by the API.
 */
const loadPayrollAction = async (branchId: string) => {
  const [staff, accounts, drawers] = await Promise.all([salonService.getStaff(branchId), salonService.getOnlineAccounts(branchId), salonService.getCashDrawers(branchId)]);
  return { staff, accounts, drawers };
};

export const PayrollExtrasPanel: React.FC<Props> = ({ view, branchId, month, staffList, onlineAccounts, hasOpenDrawer, onFeedback }) => {
  const { user } = useAuth();
  const allowanceScope = useBranchAction(view === 'INPUTS', loadPayrollAction);
  const adjustmentScope = useBranchAction(view === 'INPUTS', loadPayrollAction);
  const advanceScope = useBranchAction(view === 'ADVANCES', loadPayrollAction);
  const advanceHasDrawer = !!advanceScope.data?.drawers.some((drawer) => drawer.branchId === advanceScope.branchId && drawer.custodianUserId === user?.id && drawer.status === 'OPEN');
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<MonthlyPaySummary | null>(null);
  const [allowances, setAllowances] = useState<StaffAllowance[]>([]);
  const [adjustments, setAdjustments] = useState<PayrollAdjustment[]>([]);
  const [advances, setAdvances] = useState<SalaryAdvance[]>([]);

  const activeStaff = useMemo(() => staffList.filter((s) => s.isActive), [staffList]);
  const staffName = (id: string) => staffList.find((s) => s.id === id)?.name ?? id;
  const firstStaff = activeStaff[0]?.id ?? '';

  const [allowanceForm, setAllowanceForm] = useState({ staffId: '', name: '', amount: '' });
  const [adjForm, setAdjForm] = useState({ staffId: '', type: 'BONUS' as PayrollAdjustmentType, title: '', amount: '', notes: '' });
  const [advForm, setAdvForm] = useState({
    staffId: '', amount: '', recoveryPerMonth: '', startMonth: month, method: 'CASH' as 'CASH' | 'ONLINE', onlineAccountId: '', reason: '',
  });

  const load = async () => {
    if (!branchId) return;
    try {
      if (view === 'SUMMARY') setSummary(await salonService.getPayrollMonthlySummary(branchId, month));
      if (view === 'INPUTS') {
        const [a, j] = await Promise.all([salonService.getStaffAllowances(branchId), salonService.getPayrollAdjustments(branchId, month)]);
        setAllowances(a);
        setAdjustments(j);
      }
      if (view === 'ADVANCES') setAdvances(await salonService.getSalaryAdvances(branchId));
    } catch (e: any) {
      onFeedback('error', e.message || 'Failed to load payroll data.');
    }
  };

  useEffect(() => {
    load();
    setAdvForm((f) => ({ ...f, startMonth: month }));
  }, [view, branchId, month]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      onFeedback('success', ok);
      await load();
      return true;
    } catch (e: any) {
      onFeedback('error', e.message || 'Action failed.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  // ── Monthly summary ──────────────────────────────────────────────────────
  if (view === 'SUMMARY') {
    const t = summary?.totals;
    return (
      <div className={card}>
        <div className="p-5 border-b border-slate-100 bg-slate-50/50">
          <h3 className="text-base font-bold text-slate-900">Monthly Earnings Summary — {month}</h3>
          <p className="text-xs text-slate-500 mt-1">
            Salary (payroll run: {summary?.payrollStatus?.replace(/_/g, ' ') ?? '—'}; a draft shows as “est.” and is not payable until finalized) and commission are separate liabilities, paid
            separately. Commission counts finalized runs inside this month; “Pending” = this month's sales not yet in a commission run.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="report-records w-full text-xs">
            <thead className="bg-slate-100/70 text-slate-600 font-semibold">
              <tr>
                <th className={th}>Employee</th>
                <th className={th}>Salary Status</th>
                <th className={`${th} text-right`}>Salary Net</th>
                <th className={`${th} text-right`}>Salary Paid</th>
                <th className={`${th} text-right`}>Commission Net</th>
                <th className={`${th} text-right`}>Commission Paid</th>
                <th className={`${th} text-right`}>Pending Comm.</th>
                <th className={`${th} text-right font-bold`}>Total Earnings</th>
                <th className={`${th} text-right text-amber-600`}>Outstanding</th>
                <th className={`${th} text-right`}>Advance Bal.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(summary?.rows ?? []).map((r) => (
                <tr key={r.staffId} className="hover:bg-slate-50/50">
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-slate-900">{r.staffName}</div>
                    <div className="text-[11px] text-slate-400">{r.employeeCode} • {r.compensationType.replace(/_/g, ' ')}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">{r.salaryStatus.replace(/_/g, ' ')}</span>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {r.salaryEstimate > 0 ? (
                      <span className="text-slate-400" title="Draft preview — finalize payroll to make it payable">
                        {rs(r.salaryEstimate)} <span className="text-[10px]">est.</span>
                      </span>
                    ) : (
                      rs(r.salaryNet)
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right text-emerald-600">{rs(r.salaryPaid)}</td>
                  <td className="py-2.5 px-3 text-right">{rs(r.commissionNet)}</td>
                  <td className="py-2.5 px-3 text-right text-emerald-600">{rs(r.commissionPaid)}</td>
                  <td className="py-2.5 px-3 text-right text-slate-500">{r.commissionPending > 0 ? rs(r.commissionPending) : '—'}</td>
                  <td className="py-2.5 px-3 text-right font-bold text-slate-900">{rs(r.totalEarnings)}</td>
                  <td className="py-2.5 px-3 text-right font-semibold text-amber-600">{rs(r.totalOutstanding)}</td>
                  <td className="py-2.5 px-3 text-right text-rose-600">{r.advanceBalance > 0 ? rs(r.advanceBalance) : '—'}</td>
                </tr>
              ))}
              {summary && summary.rows.length === 0 && (
                <tr><td colSpan={10} className="py-8 text-center text-slate-400">No employees for this month.</td></tr>
              )}
            </tbody>
            {t && (
              <tfoot className="bg-slate-50 font-bold text-slate-900 border-t border-slate-200">
                <tr>
                  <td className="py-3 px-3" colSpan={2}>Totals</td>
                  <td className="py-3 px-3 text-right">
                    {rs(t.salaryNet)}
                    {t.salaryEstimate > 0 && <div className="text-[10px] font-normal text-slate-400">+ {rs(t.salaryEstimate)} est. (draft)</div>}
                  </td>
                  <td className="py-3 px-3 text-right">{rs(t.salaryPaid)}</td>
                  <td className="py-3 px-3 text-right">{rs(t.commissionNet)}</td>
                  <td className="py-3 px-3 text-right">{rs(t.commissionPaid)}</td>
                  <td className="py-3 px-3 text-right">{rs(t.commissionPending)}</td>
                  <td className="py-3 px-3 text-right">{rs(t.totalEarnings)}</td>
                  <td className="py-3 px-3 text-right text-amber-600">{rs(t.totalOutstanding)}</td>
                  <td className="py-3 px-3 text-right text-rose-600">{rs(t.advanceBalance)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    );
  }

  // ── Allowances & one-off adjustments ─────────────────────────────────────
  if (view === 'INPUTS') {
    const addAllowance = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!allowanceScope.validate()) return;
      const staffId = allowanceForm.staffId;
      if (!allowanceScope.data?.staff.some((staff) => staff.id === staffId && staff.isActive)) { onFeedback('error', 'Please select an employee in this branch.'); return; }
      const ok = await run(
        () => salonService.createStaffAllowance({ staffId, name: allowanceForm.name.trim(), amount: Number(allowanceForm.amount) }),
        `Recurring allowance added for ${staffName(staffId)}.`
      );
      if (ok) setAllowanceForm({ staffId, name: '', amount: '' });
    };
    const addAdjustment = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!adjustmentScope.validate()) return;
      const staffId = adjForm.staffId;
      if (!adjustmentScope.data?.staff.some((staff) => staff.id === staffId && staff.isActive)) { onFeedback('error', 'Please select an employee in this branch.'); return; }
      const ok = await run(
        () => salonService.createPayrollAdjustment({
          staffId, month, type: adjForm.type, title: adjForm.title.trim(), amount: Number(adjForm.amount), notes: adjForm.notes || undefined,
        }),
        `${adjForm.type.toLowerCase()} added to ${month} for ${staffName(staffId)}. Regenerate the preview to see it.`
      );
      if (ok) setAdjForm({ ...adjForm, staffId, title: '', amount: '', notes: '' });
    };

    return (
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className={card}>
          <div className="p-5 border-b border-slate-100 bg-slate-50/50">
            <h3 className="text-base font-bold text-slate-900">Recurring Monthly Allowances</h3>
            <p className="text-xs text-slate-500 mt-1">Added to every payslip while active (transport, food, mobile…).</p>
          </div>
          <form onSubmit={addAllowance} className="p-5 space-y-3 border-b border-slate-100">
            <BranchActionField value={allowanceScope.branchId} disabled={busy} onChange={(id) => { allowanceScope.setBranchId(id); setAllowanceForm((prev) => ({ ...prev, staffId: '' })); }} />
            {allowanceScope.error && <p role="alert" className="text-xs text-rose-600">{allowanceScope.error}</p>}
            <fieldset disabled={!allowanceScope.ready || busy} className="grid grid-cols-1 sm:grid-cols-2 gap-3 disabled:opacity-50">
              <LuxurySelect
                value={allowanceForm.staffId}
                onValueChange={(val) => setAllowanceForm({ ...allowanceForm, staffId: val })}
                options={[
                  { value: '', label: 'Select employee' },
                  ...((allowanceScope.data?.staff || []).filter((staff) => staff.isActive).map((s) => ({ value: s.id, label: s.name })))
                ]}
                placeholder="Select employee"
                triggerClassName="h-10 text-xs"
                contentClassName="z-[100]"
              />
              <input className={input} placeholder="Name (e.g. Transport)" required value={allowanceForm.name} onChange={(e) => setAllowanceForm({ ...allowanceForm, name: e.target.value })} />
              <input className={input} type="number" min="1" step="0.01" placeholder="Amount / month" required value={allowanceForm.amount} onChange={(e) => setAllowanceForm({ ...allowanceForm, amount: e.target.value })} />
              <button disabled={busy} className={`${primaryBtn} justify-center`}><Plus className="w-3.5 h-3.5" /> Add Allowance</button>

            </fieldset>
          </form>
          <table className="report-records w-full text-xs">
            <thead className="bg-slate-100/70 text-slate-600 font-semibold">
              <tr><th className={th}>Employee</th><th className={th}>Allowance</th><th className={`${th} text-right`}>Amount</th><th className={`${th} text-right`}>Status</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {allowances.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 px-3 font-medium text-slate-900">{staffName(a.staffId)}</td>
                  <td className="py-2.5 px-3">{a.name}</td>
                  <td className="py-2.5 px-3 text-right">{rs(a.amount)}</td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      disabled={busy}
                      onClick={() => run(() => salonService.updateStaffAllowance(a.id, { isActive: !a.isActive }), `Allowance ${a.isActive ? 'paused' : 'resumed'}.`)}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${a.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}
                      title="Click to toggle"
                    >
                      {a.isActive ? 'ACTIVE' : 'PAUSED'}
                    </button>
                  </td>
                </tr>
              ))}
              {allowances.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-slate-400">No recurring allowances.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className={card}>
          <div className="p-5 border-b border-slate-100 bg-slate-50/50">
            <h3 className="text-base font-bold text-slate-900">One-off Adjustments — {month}</h3>
            <p className="text-xs text-slate-500 mt-1">Bonus, extra allowance or deduction for this month only. Locked once the month is finalized.</p>
          </div>
          <form onSubmit={addAdjustment} className="p-5 space-y-3 border-b border-slate-100">
            <BranchActionField value={adjustmentScope.branchId} disabled={busy} onChange={(id) => { adjustmentScope.setBranchId(id); setAdjForm((prev) => ({ ...prev, staffId: '' })); }} />
            {adjustmentScope.error && <p role="alert" className="text-xs text-rose-600">{adjustmentScope.error}</p>}
            <fieldset disabled={!adjustmentScope.ready || busy} className="grid grid-cols-1 sm:grid-cols-2 gap-3 disabled:opacity-50">
              <LuxurySelect
                value={adjForm.staffId}
                onValueChange={(val) => setAdjForm({ ...adjForm, staffId: val })}
                options={[
                  { value: '', label: 'Select employee' },
                  ...((adjustmentScope.data?.staff || []).filter((staff) => staff.isActive).map((s) => ({ value: s.id, label: s.name })))
                ]}
                placeholder="Select employee"
                triggerClassName="h-10 text-xs"
                contentClassName="z-[100]"
              />
              <LuxurySelect
                value={adjForm.type}
                onValueChange={(val) => setAdjForm({ ...adjForm, type: val as PayrollAdjustmentType })}
                options={[
                  { value: 'BONUS', label: 'Bonus (+)' },
                  { value: 'ALLOWANCE', label: 'Allowance (+)' },
                  { value: 'DEDUCTION', label: 'Deduction (−)' },
                ]}
                placeholder="Adjustment type"
                triggerClassName="h-10 text-xs"
                contentClassName="z-[100]"
              />
              <input className={input} placeholder="Title (e.g. Eid bonus, Damaged dryer)" required value={adjForm.title} onChange={(e) => setAdjForm({ ...adjForm, title: e.target.value })} />
              <input className={input} type="number" min="1" step="0.01" placeholder="Amount" required value={adjForm.amount} onChange={(e) => setAdjForm({ ...adjForm, amount: e.target.value })} />
              <input className={`${input} sm:col-span-2`} placeholder="Notes (optional)" value={adjForm.notes} onChange={(e) => setAdjForm({ ...adjForm, notes: e.target.value })} />
              <div className="sm:col-span-2 flex justify-end">
                <button disabled={busy} className={primaryBtn}><Plus className="w-3.5 h-3.5" /> Add Adjustment</button>
              </div>

            </fieldset>
          </form>
          <table className="report-records w-full text-xs">
            <thead className="bg-slate-100/70 text-slate-600 font-semibold">
              <tr><th className={th}>Employee</th><th className={th}>Type</th><th className={th}>Title</th><th className={`${th} text-right`}>Amount</th><th className={`${th} text-right`}></th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {adjustments.map((a) => (
                <tr key={a.id} className={a.status === 'CANCELLED' ? 'opacity-50' : ''}>
                  <td className="py-2.5 px-3 font-medium text-slate-900">{staffName(a.staffId)}</td>
                  <td className="py-2.5 px-3"><span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${typeBadge[a.type]}`}>{a.type}</span></td>
                  <td className="py-2.5 px-3">{a.title}{a.status === 'CANCELLED' && <span className="ml-1 text-[10px] text-slate-400">(cancelled)</span>}</td>
                  <td className={`py-2.5 px-3 text-right font-semibold ${a.type === 'DEDUCTION' ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {a.type === 'DEDUCTION' ? '−' : '+'}{rs(a.amount)}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {a.locked ? (
                      <span title="Locked by finalized payroll" className="inline-flex text-slate-400"><Lock className="w-3.5 h-3.5" /></span>
                    ) : a.status === 'ACTIVE' ? (
                      <button disabled={busy} onClick={() => run(() => salonService.cancelPayrollAdjustment(a.id), 'Adjustment cancelled.')} title="Cancel" className="p-1 text-rose-600 hover:bg-rose-50 rounded-lg">
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
              {adjustments.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-slate-400">No adjustments for {month}.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ── Salary advances ──────────────────────────────────────────────────────
  const issue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!advanceScope.validate()) return;
    const staffId = advForm.staffId;
    if (!advanceScope.data?.staff.some((staff) => staff.id === staffId && staff.isActive)) { onFeedback('error', 'Please select an employee in this branch.'); return; }
    const ok = await run(
      () => salonService.issueSalaryAdvance({
        staffId, amount: Number(advForm.amount), recoveryPerMonth: advForm.recoveryPerMonth ? Number(advForm.recoveryPerMonth) : undefined,
        startMonth: advForm.startMonth, method: advForm.method, onlineAccountId: advForm.method === 'ONLINE' ? advForm.onlineAccountId : undefined,
        reason: advForm.reason.trim(),
      }),
      `Advance of Rs. ${Number(advForm.amount).toLocaleString()} paid to ${staffName(staffId)}.`
    );
    if (ok) setAdvForm({ ...advForm, staffId, amount: '', recoveryPerMonth: '', reason: '' });
  };
  const reverse = (a: SalaryAdvance) => {
    const reason = window.prompt(`Reverse advance ${a.advanceNumber} (Rs. ${a.amount.toLocaleString()})? Money comes back to your drawer/account.\nReason:`);
    if (reason?.trim()) run(() => salonService.reverseSalaryAdvance(a.id, reason.trim()), `Advance ${a.advanceNumber} reversed.`);
  };
  const statusCls = { ACTIVE: 'bg-amber-100 text-amber-800', RECOVERED: 'bg-emerald-100 text-emerald-800', REVERSED: 'bg-slate-100 text-slate-500' };

  const [staffFilter, setStaffFilter] = useState<string>('ALL');

  const staffWithLoans = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number; totalAmount: number; balance: number }>();
    for (const a of advances) {
      const existing = map.get(a.staffId) || { id: a.staffId, name: a.staffName, count: 0, totalAmount: 0, balance: 0 };
      existing.count += 1;
      if (a.status !== 'REVERSED') {
        existing.totalAmount += (Number(a.amount) || 0);
        existing.balance += (Number(a.balance) || 0);
      }
      map.set(a.staffId, existing);
    }
    for (const s of staffList) {
      if (!map.has(s.id) && s.isActive) {
        map.set(s.id, { id: s.id, name: s.name, count: 0, totalAmount: 0, balance: 0 });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.count > 0 && b.count === 0) return -1;
      if (b.count > 0 && a.count === 0) return 1;
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name);
    });
  }, [advances, staffList]);

  const selectedStaff = useMemo(() => {
    if (staffFilter === 'ALL') return null;
    return staffWithLoans.find((s) => s.id === staffFilter) || null;
  }, [staffFilter, staffWithLoans]);

  const selectedStaffMember = useMemo(() => {
    if (staffFilter === 'ALL') return null;
    return staffList.find((s) => s.id === staffFilter) || null;
  }, [staffFilter, staffList]);

  const filteredAdvances = useMemo(() => {
    if (staffFilter === 'ALL') return advances;
    return advances.filter((a) => a.staffId === staffFilter);
  }, [advances, staffFilter]);

  const advanceTotals = useMemo(() => {
    const live = filteredAdvances.filter((a) => a.status !== 'REVERSED');
    return {
      count: live.length,
      amount: live.reduce((s, a) => s + (Number(a.amount) || 0), 0),
      recoveryPerMonth: live.reduce((s, a) => s + (Number(a.recoveryPerMonth) || 0), 0),
      recoveredAmount: live.reduce((s, a) => s + (Number(a.recoveredAmount) || 0), 0),
      balance: live.reduce((s, a) => s + (Number(a.balance) || 0), 0),
    };
  }, [filteredAdvances]);

  const repaymentPct = useMemo(() => {
    if (advanceTotals.amount <= 0) return 0;
    return Math.min(100, Math.round((advanceTotals.recoveredAmount / advanceTotals.amount) * 100));
  }, [advanceTotals.amount, advanceTotals.recoveredAmount]);

  return (
    <div className="space-y-6">
      <div className={card}>
        <div className="p-5 border-b border-slate-100 bg-slate-50/50 flex items-start gap-3">
          <div className="p-2 bg-amber-50 text-amber-600 rounded-xl"><Wallet className="w-5 h-5" /></div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Issue Salary Advance</h3>
            <p className="text-xs text-slate-500 mt-1">
              Money leaves now (cash drawer or account). It is not an expense — it is recovered from payroll in monthly installments
              starting from the chosen month.
            </p>
          </div>
        </div>
        <form onSubmit={issue} className="p-5 space-y-3 border-b border-slate-100">
          <BranchActionField value={advanceScope.branchId} disabled={busy} onChange={(id) => { advanceScope.setBranchId(id); setAdvForm((prev) => ({ ...prev, staffId: '', onlineAccountId: '' })); }} />
          {advanceScope.error && <p role="alert" className="text-xs text-rose-600">{advanceScope.error}</p>}
          <fieldset disabled={!advanceScope.ready || busy} className="grid grid-cols-1 sm:grid-cols-2 gap-3 disabled:opacity-50">
            <LuxurySelect
              value={advForm.staffId}
              onValueChange={(val) => setAdvForm({ ...advForm, staffId: val })}
              options={[
                { value: '', label: 'Select employee' },
                ...((advanceScope.data?.staff || []).filter((staff) => staff.isActive).map((s) => ({ value: s.id, label: s.name })))
              ]}
              placeholder="Select employee"
              triggerClassName="h-10 text-xs"
              contentClassName="z-[100]"
            />
            <input className={input} type="number" min="1" step="0.01" placeholder="Advance amount" required value={advForm.amount} onChange={(e) => setAdvForm({ ...advForm, amount: e.target.value })} />
            <input className={input} type="number" min="1" step="0.01" placeholder="Recover / month (default all)" value={advForm.recoveryPerMonth} onChange={(e) => setAdvForm({ ...advForm, recoveryPerMonth: e.target.value })} />
            <input className={input} type="month" title="First recovery month" value={advForm.startMonth} onChange={(e) => setAdvForm({ ...advForm, startMonth: e.target.value })} />
            <LuxurySelect
              value={advForm.method}
              onValueChange={(val) => setAdvForm({ ...advForm, method: val as 'CASH' | 'ONLINE' })}
              options={[
                { value: 'CASH', label: 'Cash (my drawer)' },
                { value: 'ONLINE', label: 'Online account' },
              ]}
              placeholder="Payment method"
              triggerClassName="h-10 text-xs"
              contentClassName="z-[100]"
            />
            {advForm.method === 'ONLINE' ? (
              <LuxurySelect
                value={advForm.onlineAccountId}
                onValueChange={(val) => setAdvForm({ ...advForm, onlineAccountId: val })}
                options={[
                  { value: '', label: 'Select account…' },
                  ...((advanceScope.data?.accounts || []).filter((a) => a.isActive !== false).map((a) => ({
                    value: a.id,
                    label: `${a.accountName} (Rs. ${a.currentBalance.toLocaleString()})`
                  })))
                ]}
                placeholder="Select account…"
                triggerClassName="h-10 text-xs"
                contentClassName="z-[100]"
              />
            ) : (
              <div className={`text-[11px] self-center ${advanceHasDrawer ? 'text-emerald-600' : 'text-rose-600'}`}>
                {advanceHasDrawer ? 'Paid from your open drawer' : 'Open a cash drawer first'}
              </div>
            )}
            <input className={`${input} sm:col-span-2 lg:col-span-5`} placeholder="Reason" required value={advForm.reason} onChange={(e) => setAdvForm({ ...advForm, reason: e.target.value })} />
            <button disabled={busy} className={`${primaryBtn} justify-center`}><Plus className="w-3.5 h-3.5" /> Issue Advance</button>

          </fieldset>
        </form>
      </div>

      <div className={card}>
        {/* Staff Filter Bar */}
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 relative z-30">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#B82E69]" />
              Salary Advances Register
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {staffFilter === 'ALL'
                ? `Showing all ${filteredAdvances.length} salary advances across all employees`
                : `Showing ${filteredAdvances.length} advances for ${selectedStaff?.name || 'Selected Employee'}`}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Luxury Staff Select Dropdown (Portal Based) */}
            <div className="w-72 sm:w-84">
              <Select value={staffFilter} onValueChange={(val) => setStaffFilter(val)}>
                <SelectTrigger className="h-10 px-3.5 py-2 rounded-2xl border border-rose-200/80 bg-white/95 hover:bg-white hover:border-[#B82E69]/40 focus:ring-4 focus:ring-[#B82E69]/10 shadow-2xs text-xs font-semibold text-[#18191B] cursor-pointer">
                  <div className="flex items-center gap-2 min-w-0 pr-1">
                    <Filter className="w-3.5 h-3.5 text-[#B82E69] shrink-0" />
                    <span className="text-slate-500 font-semibold shrink-0 text-xs">Filter Staff:</span>
                    <span className="font-bold text-[#18191B] truncate text-xs">
                      {staffFilter === 'ALL' ? 'All Staff Members' : selectedStaff?.name || 'Select Staff'}
                    </span>
                    {selectedStaff ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FDF2F5] text-[#B82E69] border border-[#B82E69]/20 shrink-0 ml-auto">
                        {selectedStaff.count} {selectedStaff.count === 1 ? 'loan' : 'loans'}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0 ml-auto">
                        {advances.length}
                      </span>
                    )}
                  </div>
                </SelectTrigger>
                <SelectContent className="z-[999] min-w-[20rem] sm:min-w-[22rem] max-h-80 rounded-2xl border border-rose-100 bg-white/98 shadow-[0_16px_40px_rgba(35,21,29,0.16)] p-1.5 font-sans">
                  <SelectItem value="ALL" className="py-2.5 rounded-xl cursor-pointer">
                    <div className="flex items-center justify-between w-full gap-3">
                      <div className="flex items-center gap-2">
                        <Users className="w-4 h-4 text-[#B82E69] shrink-0" />
                        <span className="font-bold text-xs text-[#18191B]">All Staff Members</span>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0">
                        {advances.length} Records
                      </span>
                    </div>
                  </SelectItem>
                  <div className="my-1 border-t border-slate-100" />
                  {staffWithLoans.map((s) => (
                    <SelectItem key={s.id} value={s.id} className="py-2 rounded-xl cursor-pointer">
                      <div className="flex items-center justify-between w-full gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-6 h-6 rounded-lg bg-[#B82E69]/10 text-[#B82E69] flex items-center justify-center font-bold text-[10px] shrink-0">
                            {s.name.slice(0, 2).toUpperCase()}
                          </div>
                          <span className="font-semibold text-xs text-[#18191B] truncate">{s.name}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          {s.count > 0 ? (
                            <>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FDF2F5] text-[#B82E69] border border-[#B82E69]/20">
                                {s.count} {s.count === 1 ? 'loan' : 'loans'}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                                Bal: {rs(s.balance)}
                              </span>
                            </>
                          ) : (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-400">
                              No loans
                            </span>
                          )}
                        </div>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Show All Reset Button */}
            {staffFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setStaffFilter('ALL')}
                className="h-10 px-3 py-2 rounded-2xl border border-rose-200 bg-[#FDF2F5] hover:bg-[#F9E2E8] text-[#B82E69] text-xs font-bold shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
                title="Reset filter to all staff"
              >
                <X className="w-3.5 h-3.5" />
                Show All
              </button>
            )}
          </div>
        </div>

        {/* ── STAFF LOAN PROFILE CARD (EXECUTIVE SUMMARY) ── */}
        {selectedStaff && (
          <div className="p-4 sm:p-5 border-b border-[#F1DEE3] bg-gradient-to-br from-[#FDF2F5]/75 via-white to-[#FDF2F5]/45">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#B82E69]/10 border border-[#B82E69]/20 flex items-center justify-center text-[#B82E69] shrink-0 font-bold text-base shadow-2xs">
                  {selectedStaff.name.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-base font-bold text-[#18191B]">{selectedStaff.name}</h4>
                    {selectedStaffMember?.employeeCode && (
                      <span className="text-[10px] font-semibold bg-white border border-slate-200 text-slate-600 px-2 py-0.5 rounded-full shadow-2xs">
                        {selectedStaffMember.employeeCode}
                      </span>
                    )}
                    {selectedStaffMember?.designation && (
                      <span className="text-[10px] font-semibold bg-[#FDF2F5] text-[#B82E69] px-2 py-0.5 rounded-full border border-[#B82E69]/20">
                        {selectedStaffMember.designation}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#78616C] font-medium mt-0.5">
                    Individual Staff Loan History & Installment Recovery Profile
                  </p>
                </div>
              </div>

              {/* Quick Metrics Badges */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-white/95 border border-slate-200/80 rounded-xl p-2.5 shadow-2xs">
                  <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Total Loans</div>
                  <div className="text-sm sm:text-base font-extrabold text-slate-900 mt-0.5 tabular-nums">
                    {advanceTotals.count} <span className="text-[11px] font-normal text-slate-500">{advanceTotals.count === 1 ? 'record' : 'records'}</span>
                  </div>
                </div>

                <div className="bg-white/95 border border-slate-200/80 rounded-xl p-2.5 shadow-2xs">
                  <div className="text-[10px] font-semibold text-blue-600 uppercase tracking-wider">Cumulative Given</div>
                  <div className="text-sm sm:text-base font-extrabold text-blue-700 mt-0.5 tabular-nums">
                    {rs(advanceTotals.amount)}
                  </div>
                </div>

                <div className="bg-white/95 border border-slate-200/80 rounded-xl p-2.5 shadow-2xs">
                  <div className="text-[10px] font-semibold text-emerald-600 uppercase tracking-wider">Total Recovered</div>
                  <div className="text-sm sm:text-base font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                    {rs(advanceTotals.recoveredAmount)}
                  </div>
                </div>

                <div className="bg-white/95 border border-slate-200/80 rounded-xl p-2.5 shadow-2xs">
                  <div className="text-[10px] font-semibold text-rose-600 uppercase tracking-wider">Net Balance</div>
                  <div className="text-sm sm:text-base font-extrabold text-rose-700 mt-0.5 tabular-nums">
                    {rs(advanceTotals.balance)}
                  </div>
                </div>
              </div>
            </div>

            {/* Repayment Progress Bar & Status Details */}
            <div className="mt-4 pt-3 border-t border-slate-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2 text-slate-600 font-medium flex-wrap">
                <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>Monthly Deduction: <strong className="text-slate-800">{rs(advanceTotals.recoveryPerMonth)} / mo</strong></span>
                <span className="text-slate-300">•</span>
                <span>Active: <strong className="text-amber-700">{filteredAdvances.filter((a) => a.status === 'ACTIVE').length}</strong></span>
                <span className="text-slate-300">•</span>
                <span>Fully Recovered: <strong className="text-emerald-700">{filteredAdvances.filter((a) => a.status === 'RECOVERED').length}</strong></span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-[11px] text-slate-600 font-bold tabular-nums">Repayment: {repaymentPct}%</span>
                <div className="w-28 sm:w-36 h-2.5 bg-slate-200 rounded-full overflow-hidden p-0.5 shadow-inner">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                    style={{ width: `${repaymentPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="report-records w-full text-xs">
            <thead className="bg-slate-100/70 text-slate-600 font-semibold">
              <tr>
                <th className={th}>Advance #</th><th className={th}>Employee</th><th className={th}>Issued</th>
                <th className={`${th} text-right`}>Amount</th><th className={`${th} text-right`}>Per Month</th>
                <th className={`${th} text-right`}>Recovered</th><th className={`${th} text-right`}>Balance</th>
                <th className={th}>Method</th><th className={th}>Status</th><th className={`${th} text-right`}></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAdvances.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 px-3 font-semibold text-slate-900">{a.advanceNumber}</td>
                  <td className="py-2.5 px-3">
                    <div className="font-medium">{a.staffName}</div>
                    <div className="text-[11px] text-slate-400" title={a.reason}>{a.reason}</div>
                  </td>
                  <td className="py-2.5 px-3">{a.issueDate}<div className="text-[11px] text-slate-400">from {a.startMonth}</div></td>
                  <td className="py-2.5 px-3 text-right">{rs(a.amount)}</td>
                  <td className="py-2.5 px-3 text-right">{rs(a.recoveryPerMonth)}</td>
                  <td className="py-2.5 px-3 text-right text-emerald-600">
                    {rs(a.recoveredAmount)}
                    {a.recoveries.length > 0 && <div className="text-[10px] text-slate-400">{a.recoveries.map((r) => r.month).join(', ')}</div>}
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold text-rose-600">{rs(a.balance)}</td>
                  <td className="py-2.5 px-3">{a.method === 'ONLINE' ? a.onlineAccountName || 'Online' : 'Cash'}</td>
                  <td className="py-2.5 px-3"><span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${statusCls[a.status]}`}>{a.status}</span></td>
                  <td className="py-2.5 px-3 text-right">
                    {a.status === 'ACTIVE' && a.recoveries.length === 0 && (
                      <button disabled={busy} onClick={() => reverse(a)} title="Reverse advance" className="p-1 text-rose-600 hover:bg-rose-50 rounded-lg">
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {filteredAdvances.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-400">
                    {staffFilter === 'ALL' ? 'No salary advances found.' : `No salary advances found for ${selectedStaff?.name || 'this staff'}.`}
                  </td>
                </tr>
              )}
            </tbody>
            {filteredAdvances.length > 0 && (
              <tfoot className="bg-slate-100/90 font-bold text-slate-900 border-t-2 border-slate-300">
                <tr>
                  <td className="py-3 px-3 font-bold text-slate-900" colSpan={3}>
                    Total ({advanceTotals.count} {advanceTotals.count === 1 ? 'Advance' : 'Advances'}
                    {selectedStaff ? ` for ${selectedStaff.name}` : ''})
                  </td>
                  <td className="py-3 px-3 text-right font-extrabold text-slate-900 tabular-nums">
                    {rs(advanceTotals.amount)}
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-slate-900 tabular-nums">
                    {rs(advanceTotals.recoveryPerMonth)}
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-emerald-700 tabular-nums">
                    {rs(advanceTotals.recoveredAmount)}
                  </td>
                  <td className="py-3 px-3 text-right font-extrabold text-rose-700 tabular-nums">
                    {rs(advanceTotals.balance)}
                  </td>
                  <td className="py-3 px-3" colSpan={3}></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div >
  );
};
