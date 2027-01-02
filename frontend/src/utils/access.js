// Hak akses per role. Pasangannya di server: backend/weighing/permissions.py.
export const ROLE_VIEWER = "Pemantau";
export const ROLE_CASH_VIEW = "Lihat Cashflow";
export const ROLE_CASH_MANAGE = "Kelola Cashflow";
export const ROLE_MANUAL = "Timbang Manual";

const has = (roles, ...names) => names.some((name) => roles?.includes(name));

export const isAdminRole = (roles) => has(roles, "Admin");
export const canWeigh = (roles) => has(roles, "Admin", "Operator") || !has(roles, ROLE_VIEWER);
export const canWeighManual = (roles) => has(roles, "Admin", ROLE_MANUAL);
export const canViewCash = (roles) => has(roles, "Admin", ROLE_CASH_VIEW, ROLE_CASH_MANAGE);
export const canManageCash = (roles) => has(roles, "Admin", ROLE_CASH_MANAGE);
export const canEditMaster = (roles) => has(roles, "Admin", "Operator");

// Gudang yang membatasi data pengguna; "" = semua gudang.
export const warehouseScope = (roles, warehouse) =>
  isAdminRole(roles) || !warehouse?.id ? "" : String(warehouse.id);

export const inScope = (tx, scope) => !scope || String(tx.warehouse_id ?? tx.warehouse ?? "") === scope;
