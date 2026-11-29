import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import type { StaffMember, StaffRole } from '../engine/firestoreValidation';
import { auth, googleAuthProvider, testConnection } from '../lib/firebase';
import {
  ensureShopSeeded,
  ensureStaffSession,
  isBootstrappedOwnerUser,
  type ShopAuthContext,
} from '../lib/firestoreRepo';

interface FirebaseAuthContextValue {
  user: User | null;
  staffProfile: StaffMember | null;
  shopAuthContext: ShopAuthContext | null;
  role: StaffRole | null;
  authReady: boolean;
  isSigningIn: boolean;
  isCloudActive: boolean;
  isBootstrappedOwner: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  clearAuthError: () => void;
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null);

export function FirebaseAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [staffProfile, setStaffProfile] = useState<StaffMember | null>(null);
  const [shopAuthContext, setShopAuthContext] = useState<ShopAuthContext | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    void testConnection();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (cancelled) return;
      setUser(firebaseUser);
      setAuthError(null);

      if (!firebaseUser) {
        setStaffProfile(null);
        setShopAuthContext(null);
        setAuthReady(true);
        return;
      }

      try {
        const profile = await ensureStaffSession(firebaseUser);
        if (cancelled) return;
        setStaffProfile(profile);

        if (profile && profile.active) {
          const ctx = await ensureShopSeeded(firebaseUser.uid);
          if (cancelled) return;
          setShopAuthContext({
            ownerUid: ctx.ownerUid,
            authorizedUids: ctx.authorizedUids,
            actorUid: firebaseUser.uid,
          });
        } else {
          setShopAuthContext(null);
        }
      } catch (err) {
        if (!cancelled) {
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Could not initialize cloud account. Continuing in local mode.'
          );
          setStaffProfile(null);
          setShopAuthContext(null);
        }
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled or blocked.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    try {
      await signOut(auth);
      setStaffProfile(null);
      setShopAuthContext(null);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const isCloudActive = Boolean(authReady && user && staffProfile?.active && shopAuthContext);
  const role: StaffRole | null = staffProfile?.active ? staffProfile.role : null;
  const isBootstrappedOwner = isBootstrappedOwnerUser(user);

  return (
    <FirebaseAuthContext.Provider
      value={{
        user,
        staffProfile,
        shopAuthContext,
        role,
        authReady,
        isSigningIn,
        isCloudActive,
        isBootstrappedOwner,
        authError,
        signInWithGoogle,
        signOutUser,
        clearAuthError,
      }}
    >
      {children}
    </FirebaseAuthContext.Provider>
  );
}

export function useFirebaseAuth(): FirebaseAuthContextValue {
  const ctx = useContext(FirebaseAuthContext);
  if (!ctx) {
    throw new Error('useFirebaseAuth must be used within FirebaseAuthProvider');
  }
  return ctx;
}
