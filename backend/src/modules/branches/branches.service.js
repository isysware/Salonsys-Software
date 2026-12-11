import { nextSequence } from '../../lib/sequence.js';
// src/modules/branches/branches.service.js
// Branch CRUD, admin assignment and safe deactivation.

import prisma from '../../config/prisma.js';
import { auditLog } from '../../lib/audit.js';
import { requireTenantId, assertRecordScope } from '../../lib/scope.js';
import { getCurrentTenantId } from '../../lib/tenantContext.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/AppError.js';
import { toDec } from '../../lib/money.js';
import { hashPassword } from '../auth/auth.service.js';
import { toBranchDTO } from './branches.mapper.js';
import { assignAdminSchema } from './branches.schema.js';
import { assertQuotaAvailable } from '../../lib/entitlement.js';

export const toDTOs = async (branches, tx = prisma) => {
  if (!branches.length) return [];
  const tenantId = branches[0]?.tenantId || getCurrentTenantId();
  const branchIds = branches.map((b) => b.id);
  const explicitAdminIds = branches.map((b) => b.assignedAdminId).filter(Boolean);

  const adminUsers = await tx.user.findMany({
    where: {
      ...(tenantId ? { tenantId } : {}),
      OR: [
        { branchId: { in: branchIds }, role: 'ADMIN', isActive: true },
        ...(explicitAdminIds.length ? [{ id: { in: explicitAdminIds }, isActive: true }] : []),
      ],
    },
    select: { id: true, name: true, email: true, branchId: true },
    orderBy: { createdAt: 'asc' },
  });

  const branchAdminsMap = new Map();
  for (const b of branches) {
    branchAdminsMap.set(b.id, []);
  }

  for (const u of adminUsers) {
    if (u.branchId && branchAdminsMap.has(u.branchId)) {
      const list = branchAdminsMap.get(u.branchId);
      if (!list.some((existing) => existing.id === u.id)) {
        list.push(u);
      }
    }
  }

  for (const b of branches) {
    if (b.assignedAdminId) {
      const u = adminUsers.find((au) => au.id === b.assignedAdminId);
      if (u) {
        const list = branchAdminsMap.get(b.id);
        if (!list.some((existing) => existing.id === u.id)) {
          list.push(u);
        }
      }
    }
  }

  return branches.map((b) => toBranchDTO(b, branchAdminsMap.get(b.id) || []));
};

const getOrThrow = async (tx, id, tenantId) => {
  const resolvedTenantId = tenantId || getCurrentTenantId();
  const branch = await tx.branch.findUnique({ where: { id } });
  if (!branch || (resolvedTenantId && branch.tenantId !== resolvedTenantId)) {
    throw notFound('BRANCH_NOT_FOUND', `Branch '${id}' not found.`);
  }
  return branch;
};

const assertCodeFree = async (tx, code, tenantId, exceptId) => {
  const resolvedTenantId = tenantId || getCurrentTenantId();
  const clash = await tx.branch.findFirst({
    where: {
      ...(resolvedTenantId ? { tenantId: resolvedTenantId } : {}),
      code,
      ...(exceptId ? { NOT: { id: exceptId } } : {}),
    },
  });
  if (clash) throw conflict('BRANCH_CODE_TAKEN', `Branch code '${code}' is already registered to another branch.`);
};

const generateNextBranchCode = async (tx, tenantId) => nextSequence(tx, '', 'BR', tenantId);

// Branch metadata (names, codes, tax config): Super Admins can list all branches of their tenant;
// branch managers and staff are scoped strictly to their own assigned branch.
export const listBranches = async (actor) => {
  const tenantId = requireTenantId(actor);
  if (actor && actor.role !== 'SUPER_ADMIN') {
    const branches = await prisma.branch.findMany({
      where: { tenantId, id: actor.branchId },
      orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
    });
    return toDTOs(branches);
  }
  const branches = await prisma.branch.findMany({
    where: { tenantId },
    orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
  });
  return toDTOs(branches);
};

export const getBranch = async (id, actor) => {
  const tenantId = requireTenantId(actor);
  if (actor && actor.role !== 'SUPER_ADMIN' && actor.branchId !== id) {
    throw forbidden('FORBIDDEN', 'Access Denied: You do not have permission to view other branches.');
  }
  const branch = await prisma.branch.findFirst({ where: { id, tenantId } });
  if (!branch) return null;
  return (await toDTOs([branch]))[0];
};

export const createBranch = async (input, actor) => {
  const tenantId = requireTenantId(actor);
  return prisma.$transaction(async (tx) => {
    const entitlement = await tx.tenantEntitlement.findUnique({ where: { tenantId } });
    assertQuotaAvailable(await tx.branch.count({ where: { tenantId, isActive: true } }), entitlement?.maxBranches, 'BRANCH_QUOTA_EXCEEDED', 'Branch');
    const code = input.code && !/^(?:BR)-\d+$/i.test(input.code.trim())
      ? input.code.trim().toUpperCase()
      : await generateNextBranchCode(tx, tenantId);
    await assertCodeFree(tx, code, tenantId);

    // New branches start with ZERO opening float and tax disabled until explicitly configured.
    const branch = await tx.branch.create({
      data: {
        tenantId,
        name:     input.name,
        code,
        address:  input.address || 'Address Pending',
        city:     input.city || 'Lahore',
        phone:    input.phone || '+92 (42) 0000-000',
        email:    input.email || null,
        timezone: input.timezone || 'Asia/Karachi',
        currency: input.currency || 'PKR',
        taxRegistrationNumber: input.taxRegistrationNumber || null,
        taxAuthority:          input.taxAuthority || null,
        logoUrl:               input.logoUrl || null,
        taxEnabled:       false,
        taxRate:          0,
        openingCashFloat: 0,
      },
    });

    await auditLog(tx, {
      tenantId, userId: actor.id, userName: actor.name, action: 'BRANCH_CREATED', entity: 'Branch',
      entityId: branch.id, branchId: branch.id, after: branch,
    });
    return (await toDTOs([branch], tx))[0];
  }, { isolationLevel: 'Serializable' });
};

export const updateBranch = async (id, input, actor) => {
  const tenantId = requireTenantId(actor);
  if (actor && actor.role !== 'SUPER_ADMIN' && actor.branchId !== id) {
    throw forbidden('FORBIDDEN', 'Access Denied: You do not have permission to modify other branches.');
  }

  if (input.isActive === false) {
    // Deactivation must go through the blocker check.
    await deactivateBranch(id, actor);
  }

  return prisma.$transaction(async (tx) => {
    const existing = await getOrThrow(tx, id, tenantId);
    if (input.code) await assertCodeFree(tx, input.code, tenantId, id);

    const data = {};
    for (const f of ['name', 'code', 'address', 'city', 'phone', 'timezone']) {
      if (input[f]) data[f] = input[f];
    }
    if (input.email !== undefined) data.email = input.email || null;
    if (input.taxRegistrationNumber !== undefined) data.taxRegistrationNumber = input.taxRegistrationNumber || null;
    if (input.taxAuthority !== undefined) data.taxAuthority = input.taxAuthority || null;
    if (input.logoUrl !== undefined) {
      data.logoUrl = (input.logoUrl && typeof input.logoUrl === 'string' && input.logoUrl.trim().length > 0)
        ? input.logoUrl.trim()
        : null;
    }
    if (input.isActive === true) data.isActive = true;

    const branch = await tx.branch.update({ where: { id }, data });
    await auditLog(tx, {
      tenantId, userId: actor.id, userName: actor.name,
      action: input.isActive === true && !existing.isActive ? 'BRANCH_REACTIVATED' : 'BRANCH_UPDATED',
      entity: 'Branch', entityId: id, branchId: id, before: existing, after: branch,
    });
    return (await toDTOs([branch], tx))[0];
  });
};

export const assignBranchAdmin = async (branchId, adminUserId, actor, credentials = {}) => {
  const tenantId = requireTenantId(actor);
  return prisma.$transaction(async (tx) => {
    const branch = await getOrThrow(tx, branchId, tenantId);
    const user = await tx.user.findUnique({ where: { id: adminUserId } });
    assertRecordScope(user, tenantId, 'user');
    if (user.role !== 'ADMIN') throw badRequest('NOT_ADMIN', `User '${user.name}' does not have the ADMIN role.`);
    if (!user.isActive) throw badRequest('USER_INACTIVE', `Cannot assign inactive administrator '${user.name}' to a branch.`);

    let assignedUser = user;
    // A login belongs to one branch. Additional branches get independent accounts.
    const otherAssignment = (user.branchId && user.branchId !== branchId)
      || await tx.branch.findFirst({ where: { tenantId, assignedAdminId: user.id, NOT: { id: branchId } } });
    if (otherAssignment) {
      const input = assignAdminSchema.safeParse({ adminUserId, email: credentials.email, password: credentials.password });
      if (!input.success || !input.data.email || !input.data.password) {
        throw badRequest('BRANCH_CREDENTIALS_REQUIRED', 'A valid new login email and password (6–72 characters) are required for this branch.');
      }
      const { email, password } = input.data;
      if (await tx.user.findUnique({ where: { email } })) {
        throw conflict('EMAIL_TAKEN', 'This login email is already registered. Use a new email for this branch.');
      }
      assignedUser = await tx.user.create({ data: {
        tenantId,
        name: user.name, role: 'ADMIN', branchId, email,
        passwordHash: await hashPassword(password),
        title: user.title, phone: user.phone, avatarUrl: user.avatarUrl,
      } });
    } else if (user.branchId !== branchId) {
      await tx.user.update({ where: { id: user.id }, data: { branchId } });
    }

    const updated = await tx.branch.update({
      where: { id: branchId },
      data: { assignedAdminId: assignedUser.id },
    });

    await auditLog(tx, {
      tenantId, userId: actor.id, userName: actor.name, action: 'BRANCH_ADMIN_ASSIGNED', entity: 'Branch',
      entityId: branchId, branchId, before: { assignedAdminId: branch.assignedAdminId },
      after: { assignedAdminId: assignedUser.id, adminName: user.name },
    });
    return (await toDTOs([updated], tx))[0];
  });
};

export const unassignBranchAdmin = async (branchId, adminUserId, actor) => {
  const tenantId = requireTenantId(actor);
  return prisma.$transaction(async (tx) => {
    const branch = await getOrThrow(tx, branchId, tenantId);
    const user = await tx.user.findUnique({ where: { id: adminUserId } });
    assertRecordScope(user, tenantId, 'user');

    if (user.branchId === branchId) {
      await tx.user.update({
        where: { id: user.id },
        data: { branchId: null },
      });
    }

    let nextAdminId = branch.assignedAdminId;
    if (branch.assignedAdminId === user.id) {
      const remainingAdmin = await tx.user.findFirst({
        where: { tenantId, branchId, role: 'ADMIN', isActive: true, NOT: { id: user.id } },
      });
      nextAdminId = remainingAdmin ? remainingAdmin.id : null;
      await tx.branch.update({
        where: { id: branchId },
        data: { assignedAdminId: nextAdminId },
      });
    }

    await auditLog(tx, {
      tenantId, userId: actor.id, userName: actor.name, action: 'BRANCH_ADMIN_UNASSIGNED', entity: 'Branch',
      entityId: branchId, branchId, before: { assignedAdminId: branch.assignedAdminId },
      after: { assignedAdminId: nextAdminId, unassignedUser: user.name },
    });

    const refreshed = await tx.branch.findUnique({ where: { id: branchId } });
    return (await toDTOs([refreshed], tx))[0];
  });
};

/** Everything that must be closed/moved before a branch can be deactivated. */
export const checkDeactivationBlockers = async (id, tx = prisma, tenantId) => {
  const resolvedTenantId = tenantId || getCurrentTenantId();
  await getOrThrow(tx, id, resolvedTenantId);
  const blockers = [];

  const activeUsers = await tx.user.findMany({
    where: { ...(resolvedTenantId ? { tenantId: resolvedTenantId } : {}), branchId: id, isActive: true },
    select: { name: true },
  });
  if (activeUsers.length) {
    blockers.push(
      `Branch has ${activeUsers.length} active login account(s) (${activeUsers.map((u) => u.name).join(', ')}). Deactivate or reassign them first.`
    );
  }

  const activeStaff = await tx.staff.count({
    where: { ...(resolvedTenantId ? { tenantId: resolvedTenantId } : {}), branchId: id, isActive: true },
  });
  if (activeStaff) blockers.push(`Branch has ${activeStaff} active staff member(s). Deactivate or transfer them first.`);

  // Cash drawers (not the vault) still holding cash: expected cash = Σ IN − Σ OUT.
  const openDrawers = await tx.cashDrawer.findMany({
    where: { ...(resolvedTenantId ? { tenantId: resolvedTenantId } : {}), branchId: id, kind: 'DRAWER', status: { not: 'SETTLED' } },
    select: { id: true },
  });
  if (openDrawers.length) {
    const sums = await tx.drawerMovement.groupBy({
      by: ['direction'],
      where: { ...(resolvedTenantId ? { tenantId: resolvedTenantId } : {}), drawerId: { in: openDrawers.map((d) => d.id) } },
      _sum: { amount: true },
    });
    const inSum = sums.find((s) => s.direction === 'IN')?._sum.amount ?? 0;
    const outSum = sums.find((s) => s.direction === 'OUT')?._sum.amount ?? 0;
    const total = toDec(inSum).minus(toDec(outSum));
    if (total.greaterThan(0)) {
      blockers.push(
        `Branch holds PKR ${total.toNumber().toLocaleString('en-PK')} in active cash drawers. Perform shift close & custody transfer first.`
      );
    }
  }

  const pendingSettlements = await tx.settlement.count({
    where: { ...(resolvedTenantId ? { tenantId: resolvedTenantId } : {}), branchId: id, status: 'SUBMITTED' },
  });
  if (pendingSettlements) blockers.push(`Branch has ${pendingSettlements} cash settlement(s) awaiting verification.`);

  return { canDeactivate: blockers.length === 0, blockers };
};

export const deactivateBranch = async (id, actor) => {
  if (actor.role !== 'SUPER_ADMIN') {
    throw forbidden('FORBIDDEN', 'Access Denied: Only Super Administrators can deactivate salon branches.');
  }
  const tenantId = requireTenantId(actor);
  return prisma.$transaction(async (tx) => {
    const { canDeactivate, blockers } = await checkDeactivationBlockers(id, tx, tenantId);
    if (!canDeactivate) {
      throw conflict('BRANCH_HAS_BLOCKERS', `Cannot deactivate branch due to active dependencies:\n• ${blockers.join('\n• ')}`, blockers);
    }
    const branch = await tx.branch.update({ where: { id }, data: { isActive: false } });
    await auditLog(tx, {
      tenantId, userId: actor.id, userName: actor.name, action: 'BRANCH_DEACTIVATED', entity: 'Branch', entityId: id, branchId: id,
    });
    return { success: true, message: `Branch '${branch.name}' has been deactivated.` };
  });
};

export const deleteBranch = async (id, actor) => {
  if (actor.role !== 'SUPER_ADMIN') {
    throw forbidden('FORBIDDEN', 'Access Denied: Only Super Administrators can delete salon branches.');
  }
  const tenantId = requireTenantId(actor);

  return prisma.$transaction(async (tx) => {
    const totalBranches = await tx.branch.count({ where: { tenantId } });
    if (totalBranches <= 1) {
      throw badRequest('CANNOT_DELETE_LAST_BRANCH', 'Cannot delete the only remaining branch in the system.');
    }

    const branch = await getOrThrow(tx, id, tenantId);

    // 1. Unassign users linked to this branch
    await tx.user.updateMany({ where: { tenantId, branchId: id }, data: { branchId: null } });

    // 2. Bookings, Refunds & Invoices
    await tx.bookingPayment.deleteMany({ where: { tenantId, booking: { branchId: id } } }).catch(() => {});
    await tx.booking.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.refundLine.deleteMany({ where: { refund: { tenantId, invoice: { branchId: id } } } }).catch(() => {});
    await tx.invoiceRefund.deleteMany({ where: { tenantId, invoice: { branchId: id } } }).catch(() => {});
    await tx.invoiceLineBatch.deleteMany({ where: { line: { invoice: { tenantId, branchId: id } } } }).catch(() => {});
    await tx.invoiceLineComponent.deleteMany({ where: { line: { invoice: { tenantId, branchId: id } } } }).catch(() => {});
    await tx.invoiceLine.deleteMany({ where: { invoice: { tenantId, branchId: id } } }).catch(() => {});
    await tx.invoicePayment.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.commissionEvent.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.invoice.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});

    // 3. Appointments
    await tx.appointmentPackageComponent.deleteMany({ where: { appointmentItem: { appointment: { tenantId, branchId: id } } } }).catch(() => {});
    await tx.appointmentItem.deleteMany({ where: { appointment: { tenantId, branchId: id } } }).catch(() => {});
    await tx.appointmentReschedule.deleteMany({ where: { appointment: { tenantId, branchId: id } } }).catch(() => {});
    await tx.appointment.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});

    // 4. Tips & Commissions
    await tx.tipPayout.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.tipAllocation.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.tipReceipt.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.commissionPayment.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.commissionStatement.deleteMany({ where: { run: { tenantId, branchId: id } } }).catch(() => {});
    await tx.commissionRun.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});

    // 5. Staff Loans & Payroll
    await tx.advanceRecovery.deleteMany({ where: { advance: { tenantId, branchId: id } } }).catch(() => {});
    await tx.salaryAdvance.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.payrollAdjustment.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.payrollPolicy.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.payrollPayment.deleteMany({ where: { payslip: { run: { tenantId, branchId: id } } } }).catch(() => {});
    await tx.payslip.deleteMany({ where: { run: { tenantId, branchId: id } } }).catch(() => {});
    await tx.payrollRun.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});

    // 6. Attendance, Devices & Overtime
    await tx.deviceLog.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.device.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.branchHoliday.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.attendanceCorrection.deleteMany({ where: { record: { tenantId, branchId: id } } }).catch(() => {});
    await tx.attendancePunch.deleteMany({ where: { record: { tenantId, branchId: id } } }).catch(() => {});
    await tx.attendanceRecord.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.leaveRecord.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.overtimeRecord.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});

    // 7. Inventory & Purchases
    await tx.stockSettlementLine.deleteMany({ where: { settlement: { tenantId, branchId: id } } }).catch(() => {});
    await tx.stockSettlement.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.supplierReturnLine.deleteMany({ where: { return: { tenantId, branchId: id } } }).catch(() => {});
    await tx.supplierReturn.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.purchaseLine.deleteMany({ where: { purchase: { tenantId, branchId: id } } }).catch(() => {});
    await tx.purchase.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.supplierPayment.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.supplierLedger.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.supplier.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.stockMovement.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.inventoryBatch.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});

    // 8. Expenses, Cash Drawers & Accounts
    await tx.expense.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.expenseCategory.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.cashVarianceAdjustment.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.settlement.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.cashTransfer.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.drawerMovement.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.cashDrawer.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.accountMovement.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.paymentAccount.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.taxRule.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});

    // 9. Catalogue & Packages
    await tx.packageComponent.deleteMany({ where: { package: { tenantId, branchId: id } } }).catch(() => {});
    await tx.package.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.service.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.serviceCategory.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});

    // 10. Staff
    await tx.staffCompensationHistory.deleteMany({ where: { staff: { tenantId, branchId: id } } }).catch(() => {});
    await tx.staffAllowance.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.staff.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});

    // 11. Clients, Audit & Sequences
    await tx.client.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.auditEvent.deleteMany({ where: { tenantId, branchId: id } }).catch(() => {});
    await tx.sequence.deleteMany({
      where: {
        tenantId,
        OR: [
          { branchCode: branch.code },
          { branchCode: { startsWith: `${branch.code}:` } },
        ],
      },
    }).catch(() => {});

    // 12. Delete Branch itself
    await tx.branch.delete({ where: { id } });

    await auditLog(tx, {
      tenantId,
      userId: actor.id,
      userName: actor.name,
      action: 'BRANCH_DELETED',
      entity: 'Branch',
      entityId: id,
      branchId: null,
      before: branch,
    });

    return { success: true, message: `Branch '${branch.name}' (${branch.code}) has been permanently deleted.` };
  });
};
