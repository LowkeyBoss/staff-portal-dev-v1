import { apiRequest } from './client';

type ObjectMap = Record<string, unknown>;
const object = (v: unknown): ObjectMap | null => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as ObjectMap : null;

/** Only consume fields with known semantics. Never treat a missing/failed panel as zero. */
export function readStaffTotal(payload: unknown): number {
  const staff = object(object(object(payload)?.panels)?.staff);
  const total = object(staff?.data)?.total;
  if (staff?.name !== 'staff' || staff.ok !== true || typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) {
    throw new Error('Staff total is unavailable.');
  }
  return total;
}

export async function loadStaffTotal(): Promise<number> {
  return readStaffTotal(await apiRequest<unknown>('/dashboard/summary', { cache: 'no-store' }));
}
