import { useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { setPushAccount } from '@/lib/push';

/** Ties this phone to the signed-in account for phone notifications, and unties it after sign-out. App only. */
export function PushSync() {
  const { session, loading } = useAuth();
  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (!loading) void setPushAccount(userId);
  }, [userId, loading]);
  return null;
}
