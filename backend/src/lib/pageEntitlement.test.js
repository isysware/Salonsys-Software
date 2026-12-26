import { describe, expect, it } from 'vitest';
import { assertRouteEntitled, effectivePageKeys, pageKeyForPath } from './entitlement.js';

describe('page-level effective entitlement resolver', () => {
  it('normalizes mounted API prefixes before resolving canonical report keys', () => {
    expect(pageKeyForPath('/api/v1/reports/sales-invoices')).toBe('report.sales_invoices');
    expect(pageKeyForPath('/v1/reports/sales-invoices')).toBe('report.sales_invoices');
  });
  it('does not fall back to legacy modules for an explicit empty page selection', () => {
    const keys = effectivePageKeys({ entitlementMode: 'PAGE_LEVEL', enabledFeatures: ['pos', 'reports_basic'], pageEntitlementKeys: [] });
    expect(keys.has('page.dashboard')).toBe(true);
    expect(keys.has('page.pos.billing')).toBe(false);
    expect(keys.has('report.sales_invoices')).toBe(false);
  });

  it('expands legacy modules only in legacy mode', () => {
    const keys = effectivePageKeys({ entitlementMode: 'LEGACY_MODULES', enabledFeatures: ['pos'] });
    expect(keys.has('page.pos.billing')).toBe(true);
    expect(keys.has('report.sales_invoices')).toBe(true);
  });

  it('preserves exact page-level selections', () => {
    const keys = effectivePageKeys({ entitlementMode: 'PAGE_LEVEL', enabledFeatures: ['pos'], pageEntitlementKeys: ['page.services.catalogue'] });
    expect(keys.has('page.services.catalogue')).toBe(true);
    expect(keys.has('page.pos.billing')).toBe(false);
  });

  it('protects page routes and shared aliases in PAGE_LEVEL mode', () => {
    const entitlement = { subscriptionStatus: 'ACTIVE', enabledFeatures: ['pos'], entitlementMode: 'PAGE_LEVEL', pageEntitlementKeys: ['page.pos.billing', 'capability.client_khata'] };
    expect(() => assertRouteEntitled(entitlement, '/pos', 'pos')).not.toThrow();
    expect(() => assertRouteEntitled(entitlement, '/packages', 'services')).toThrow(/not included/i);
    expect(() => assertRouteEntitled(entitlement, '/invoices/outstanding', 'clients')).not.toThrow();
    expect(() => assertRouteEntitled({ ...entitlement, pageEntitlementKeys: [] }, '/pos', 'pos')).toThrow(/not included/i);
  });

  it('maps individual report routes to canonical keys', () => {
    const routes = [
      ['/reports/income-expense', 'report.income_expense'], ['/reports/operating-profit', 'report.operating_profit'],
      ['/reports/detailed-income', 'report.detailed_income'], ['/reports/detailed-expenses', 'report.detailed_expenses'],
      ['/reports/tax', 'report.tax'], ['/reports/debit-credit', 'report.debit_credit'],
      ['/reports/sales-invoices', 'report.sales_invoices'], ['/reports/unpaid-invoices', 'report.receivables'],
      ['/reports/appointments', 'report.appointments'], ['/reports/staff-performance', 'report.staff_performance'],
      ['/reports/staff-salary', 'report.staff_salary'], ['/reports/staff-commission', 'report.staff_commission'],
      ['/reports/attendance-overtime', 'report.attendance_overtime'], ['/reports/tips-statement', 'report.tips_statement'],
      ['/reports/inventory-movement', 'report.inventory_movement'],
    ];
    for (const [route, key] of routes) expect(pageKeyForPath(route)).toBe(key);
  });

  it('maps required expense category reads to the Expense page entitlement', () => {
    expect(pageKeyForPath('/api/v1/expense-categories')).toBe('page.expenses.manage');
    expect(pageKeyForPath('/api/v1/expense-categories/')).toBe('page.expenses.manage');
  });
});
