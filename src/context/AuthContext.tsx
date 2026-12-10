import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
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

  const loadMembershipAndShop = useCallback(async (activeSession: Session | null) => {
    if (!activeSession?.user) {
      setMembership(null);
      setShop(null);
      setLogoUrl(null);
      setMembershipError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setMembershipError(null);

    const { data: memberRows, error: memberErr } = await supabase.rpc('get_my_shop_membership');
    if (memberErr) {
      setMembershipError(memberErr.message);
      setMembership(null);
      setShop(null);
      setLoading(false);
      return;
    }

    const first = memberRows?.[0];
    if (!first || (first.role !== 'owner' && first.role !== 'staff')) {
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
      setShop(null);
      setLogoUrl(null);
      setLoading(false);
      return;
    }

    setShop(shopData);
    const signed = await getAttachmentSignedUrl(shopData.logo_path, 3600);
    setLogoUrl(signed);
    setLoading(false);
  }, []);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      void loadMembershipAndShop(data.session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      void loadMembershipAndShop(nextSession);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadMembershipAndShop]);

  const refreshShop = useCallback(async () => {
    await loadMembershipAndShop(session);
  }, [loadMembershipAndShop, session]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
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
