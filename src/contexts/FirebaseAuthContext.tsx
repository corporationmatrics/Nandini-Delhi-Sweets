import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { StaffMember, StaffRole } from '../engine/firestoreValidation';
import type { ShopAuthContext } from '../lib/firestoreRepo';

interface FirebaseRuntime {
  authMod: typeof import('firebase/auth');
  firebaseMod: typeof import('../lib/firebase');
  repoMod: typeof import('../lib/firestoreRepo');
}

let firebaseRuntimePromise: Promise<FirebaseRuntime> | null = null;

function loadFirebaseRuntime(): Promise<FirebaseRuntime> {
  if (!firebaseRuntimePromise) {
    firebaseRuntimePromise = Promise.all([
      import('firebase/auth'),
      import('../lib/firebase'),
      import('../lib/firestoreRepo'),
    ]).then(([authMod, firebaseMod, repoMod]) => ({
      authMod,
      firebaseMod,
      repoMod,
    }));
  }
  return firebaseRuntimePromise;
}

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
  const [isBootstrappedOwner, setIsBootstrappedOwner] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unsub: (() => void) | null = null;

    // Defer loading Firebase SDK until right after initial paint so UI renders instantly
    const startTimer = window.setTimeout(() => {
      loadFirebaseRuntime()
        .then(({ authMod, firebaseMod, repoMod }) => {
          if (cancelled) return;
          void firebaseMod.testConnection();
          unsub = authMod.onAuthStateChanged(firebaseMod.auth, async (firebaseUser) => {
            if (cancelled) return;
            setUser(firebaseUser);
            setIsBootstrappedOwner(repoMod.isBootstrappedOwnerUser(firebaseUser));
            setAuthError(null);

            if (!firebaseUser) {
              setStaffProfile(null);
              setShopAuthContext(null);
              setAuthReady(true);
              return;
            }

            try {
              const profile = await repoMod.ensureStaffSession(firebaseUser);
              if (cancelled) return;
              setStaffProfile(profile);

              if (profile && profile.active) {
                const ctx = await repoMod.ensureShopSeeded(firebaseUser.uid);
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
        })
        .catch(() => {
          if (!cancelled) setAuthReady(true);
        });
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      unsub?.();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const { authMod, firebaseMod } = await loadFirebaseRuntime();
      await authMod.signInWithPopup(firebaseMod.auth, firebaseMod.googleAuthProvider);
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
      const { authMod, firebaseMod } = await loadFirebaseRuntime();
      await authMod.signOut(firebaseMod.auth);
      setStaffProfile(null);
      setShopAuthContext(null);
      setIsBootstrappedOwner(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign out.');
    }
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const isCloudActive = Boolean(authReady && user && staffProfile?.active && shopAuthContext);
  const role: StaffRole | null = staffProfile?.active ? staffProfile.role : null;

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
