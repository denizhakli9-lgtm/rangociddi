import { createContext, useContext } from 'react';
import type { Business } from '@/lib/types';

interface OwnerValue {
  business: Business;
  reload: () => Promise<void>;
  /**
   * Who is editing. 'field': a field agent filling in a business they brought in (saha paneli). The
   * catalogue screens are shared; the profile hides the owner-only money settings and saves through
   * the agent's own function.
   */
  actor?: 'owner' | 'field';
}

export const OwnerContext = createContext<OwnerValue | null>(null);

export function useOwnerBusiness(): OwnerValue {
  const ctx = useContext(OwnerContext);
  if (!ctx) throw new Error('useOwnerBusiness must be used inside OwnerArea');
  return ctx;
}
