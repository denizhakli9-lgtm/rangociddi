import { createContext, useContext } from 'react';
import type { Business } from '@/lib/types';

/**
 * Who is editing. 'field': a field agent filling in a business they brought in (saha paneli).
 * 'admin': a Rango admin editing any business from the admin panel. The catalogue screens are
 * shared; the profile hides the owner-only money settings and saves through the agent's own function.
 */
export type OwnerActor = 'owner' | 'field' | 'admin';

interface OwnerValue {
  business: Business;
  reload: () => Promise<void>;
  actor?: OwnerActor;
}

export const OwnerContext = createContext<OwnerValue | null>(null);

export function useOwnerBusiness(): OwnerValue {
  const ctx = useContext(OwnerContext);
  if (!ctx) throw new Error('useOwnerBusiness must be used inside OwnerArea');
  return ctx;
}

/**
 * Someone other than the owner is editing (field agent or admin). Their screens save only the fields
 * they changed, so the owner's newer edits are not overwritten by values loaded earlier, and they
 * reload the surrounding panel after a change.
 */
export function editsOnBehalf(actor: OwnerActor | undefined): boolean {
  return actor === 'field' || actor === 'admin';
}
