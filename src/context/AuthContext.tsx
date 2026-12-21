import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getAttachmentSignedUrl, supabase } from '../lib/supabase';
import type { Tables } from '../types/database';

export type ShopRole = 'owner' | 'staff';

interface ShopMembership {
  shop_id: string;
  shop_name: string;
  role: ShopRole;
  full_name: string | null;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
  membership: ShopMembership | null;
  shop: Tables<'shops'> | null;
  logoUrl: string | null;
  isOwner: boolean;
  isStaff: boolean;
  membershipError: string | null;
  refreshShop: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [membership, setMembership] = useState<ShopMembership | null>(null);
  const [shop, setShop] = useState<Tables<'shops'> | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [membershipError, setMembershipError] = useState<string | null>(null);
  const loadedUserIdRef = useRef<string | null>(null);
  const hasLoadedRef = useRef(false);

  const loadMembershipAndShop = useCallback(
    async (activeSession: Session | null, options?: { silent?: boolean }) => {
      if (!activeSession?.user) {
        loadedUserIdRef.current = null;
        hasLoadedRef.current = false;
        setMembership(null);
        setShop(null);
        setLogoUrl(null);
        setMembershipError(null);
        setLoading(false);
        return;
      }

      const isDifferentUser = loadedUserIdRef.current !== activeSession.user.id;
      const shouldShowLoader = !options?.silent && (!hasLoadedRef.current || isDifferentUser);

      if (shouldShowLoader) {
        setLoading(true);
      }
      setMembershipError(null);

      const { data: memberRows, error: memberErr } = await supabase.rpc('get_my_shop_membership');
      if (memberErr) {
        setMembershipError(memberErr.message);
        if (shouldShowLoader) {
          setMembership(null);
          setShop(null);
          loadedUserIdRef.current = null;
        }
        hasLoadedRef.current = true;
        setLoading(false);
        return;
      }

      const first = memberRows?.[0];
      if (!first || (first.role !== 'owner' && first.role !== 'staff')) {
        loadedUserIdRef.current = null;
        hasLoadedRef.current = true;
        setMembership(null);
        setShop(null);
        setMembershipError('Your account is not assigned to S A & Sons Lubricants. Please contact the shop owner.');
        setLoading(false);
        return;
      }

      const parsedMembership: ShopMembership = {
        shop_id: first.shop_id,
        shop_name: first.shop_name,
        role: first.role as ShopRole,
        full_name: first.full_name ?? null,
      };
      setMembership(parsedMembership);

      const { data: shopData, error: shopErr } = await supabase
        .from('shops')
        .select('*')
        .eq('id', parsedMembership.shop_id)
        .single();

      if (shopErr || !shopData) {
        setMembershipError(shopErr?.message ?? 'Unable to load shop configuration.');
        if (shouldShowLoader) {
          setShop(null);
          setLogoUrl(null);
        }
        hasLoadedRef.current = true;
        setLoading(false);
        return;
      }

      loadedUserIdRef.current = activeSession.user.id;
      hasLoadedRef.current = true;
      setShop(shopData);
      const signed = await getAttachmentSignedUrl(shopData.logo_path, 3600);
      setLogoUrl(signed);
      setLoading(false);
    },
    []
  );

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      void loadMembershipAndShop(data.session, { silent: false });
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);

      if (event === 'SIGNED_OUT' || !nextSession?.user) {
        void loadMembershipAndShop(null);
        return;
      }

      // CRITICAL: Opening the OS file picker / mobile camera blurs the tab, and returning
      // causes Supabase to emit SIGNED_IN or TOKEN_REFRESHED. Ignore duplicate events for the
      // already-loaded user so open modals, form fields, and selected files are never wiped!
      const isSameLoadedUser =
        hasLoadedRef.current && loadedUserIdRef.current === nextSession.user.id;
      if (
        isSameLoadedUser &&
        (event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED' ||
          event === 'INITIAL_SESSION' ||
          event === 'SIGNED_IN')
      ) {
        return;
      }

      void loadMembershipAndShop(nextSession, { silent: isSameLoadedUser });
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadMembershipAndShop]);

  const refreshShop = useCallback(async () => {
    await loadMembershipAndShop(session, { silent: true });
  }, [loadMembershipAndShop, session]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    loadedUserIdRef.current = null;
    hasLoadedRef.current = false;
    setMembership(null);
    setShop(null);
    setLogoUrl(null);
  }, []);

  const isOwner = membership?.role === 'owner';
  const isStaff = membership?.role === 'staff';

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        loading,
        membership,
        shop,
        logoUrl,
        isOwner,
        isStaff,
        membershipError,
        refreshShop,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
