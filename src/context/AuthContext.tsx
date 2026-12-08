import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, googleProvider, BOOTSTRAP_ADMIN_EMAIL } from '../lib/firebase';
import {
  DEFAULT_FIRM_ID,
  getAdminAccessRecord,
  getUserProfile,
  markSessionSignedOut,
  recordLoginSession,
  updateOwnRequestedRole,
} from '../services/firestoreService';
import { clampStr, generateSafeId } from '../lib/formatters';
import type { AdminAccessRecord, RequestedAccountRole, UserProfile, UserRole } from '../types';

const SIGNUP_INTENT_STORAGE_KEY = 'ledgeraxis_signup_intent';
const SESSION_ID_STORAGE_KEY = 'ledgeraxis_active_session_id';

interface StoredSignupIntent {
  email?: string;
  requestedRole: RequestedAccountRole;
  designation: string;
}

function saveSignupIntent(intent: StoredSignupIntent) {
  try {
    localStorage.setItem(SIGNUP_INTENT_STORAGE_KEY, JSON.stringify(intent));
  } catch {
    // Ignore storage unavailability
  }
}

function readSignupIntent(emailLower: string): StoredSignupIntent | null {
  try {
    const raw = localStorage.getItem(SIGNUP_INTENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSignupIntent;
    if (!parsed || (parsed.requestedRole !== 'client' && parsed.requestedRole !== 'ca')) {
      return null;
    }
    if (parsed.email && parsed.email !== emailLower) return null;
    return parsed;
  } catch {
    return null;
  }
}

function clearSignupIntent() {
  try {
    localStorage.removeItem(SIGNUP_INTENT_STORAGE_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

function formatAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code || '')
      : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email address or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in or resetting your password.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 8 characters with uppercase, lowercase, number, and symbol.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes before trying again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact your practice administrator.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console. Enable it under Authentication → Sign-in method, or use Continue with Google.';
    case 'auth/popup-blocked':
      return 'Pop-up was blocked by your browser. Please allow pop-ups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Check your internet connection and try again.';
    default:
      if (err instanceof Error && err.message.includes('popup-closed-by-user')) {
        return '';
      }
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  role: UserRole;
  requestedRole: RequestedAccountRole;
  userProfile: UserProfile | null;
  adminAccessRecord: AdminAccessRecord | null;
  firmId: string;
  currentSessionId: string;
  isFirmStaff: boolean;
  isFirmAdmin: boolean;
  isBootstrapAdmin: boolean;
  signingIn: boolean;
  authError: string;
  authNotice: string;
  clearAuthMessages: () => void;
  signInWithGoogle: (requestedRole?: RequestedAccountRole, designation?: string) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (
    fullName: string,
    email: string,
    password: string,
    requestedRole: RequestedAccountRole,
    designation?: string
  ) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<boolean>;
  resendVerificationEmail: () => Promise<void>;
  reloadUser: () => Promise<boolean>;
  switchRequestedAccountType: (
    nextRole: RequestedAccountRole,
    designation?: string
  ) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const FIRM_STAFF_ROLES: UserRole[] = ['owner', 'admin', 'ca', 'manager', 'employee'];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [role, setRole] = useState<UserRole>('client');
  const [requestedRole, setRequestedRole] = useState<RequestedAccountRole>('client');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [adminAccessRecord, setAdminAccessRecord] = useState<AdminAccessRecord | null>(null);
  const [currentSessionId, setCurrentSessionId] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');

  const syncUserSession = async (fbUser: User | null) => {
    setUser(fbUser);
    if (!fbUser || !fbUser.email) {
      setRole('client');
      setRequestedRole('client');
      setUserProfile(null);
      setAdminAccessRecord(null);
      setCurrentSessionId('');
      setAuthReady(true);
      return;
    }

    const emailLower = fbUser.email.toLowerCase();
    const isBootstrap = emailLower === BOOTSTRAP_ADMIN_EMAIL && fbUser.emailVerified;
    const accessRec = fbUser.emailVerified ? await getAdminAccessRecord(fbUser.uid) : null;
    setAdminAccessRecord(accessRec);

    const resolvedRole: UserRole = isBootstrap
      ? 'owner'
      : accessRec?.role || 'client';
    setRole(resolvedRole);

    const resolvedFirmId = accessRec?.firmId || DEFAULT_FIRM_ID;
    const isStaffResolved = FIRM_STAFF_ROLES.includes(resolvedRole);
    const intent = readSignupIntent(emailLower);

    // Ensure user profile exists cleanly in /users/{uid} once verified
    try {
      if (fbUser.emailVerified) {
        const existing = await getUserProfile(fbUser.uid);
        if (!existing) {
          const desiredRequestedRole: RequestedAccountRole = isStaffResolved
            ? 'ca'
            : intent?.requestedRole || 'client';
          const desiredDesignation =
            resolvedRole === 'owner'
              ? 'Firm Owner / Managing Partner'
              : resolvedRole === 'admin'
                ? 'Practice Administrator'
                : resolvedRole === 'manager'
                  ? 'Audit & Tax Manager'
                  : resolvedRole === 'ca'
                    ? 'Chartered Accountant'
                    : resolvedRole === 'employee'
                      ? 'Article / Executive'
                      : intent?.designation ||
                        (desiredRequestedRole === 'ca' ? 'Senior CA' : 'Client Portal User');

          await setDoc(doc(db, 'users', fbUser.uid), {
            uid: fbUser.uid,
            email: clampStr(emailLower, 160),
            displayName: clampStr(fbUser.displayName || emailLower.split('@')[0], 120),
            role: resolvedRole,
            requestedRole: desiredRequestedRole,
            designation: clampStr(desiredDesignation, 100),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          clearSignupIntent();
          const created = await getUserProfile(fbUser.uid);
          setUserProfile(created);
          setRequestedRole(created?.requestedRole || desiredRequestedRole);
        } else {
          setUserProfile(existing);
          const resolvedReq: RequestedAccountRole = isStaffResolved
            ? 'ca'
            : existing.requestedRole || intent?.requestedRole || 'client';
          setRequestedRole(resolvedReq);
          if (intent) clearSignupIntent();
        }

        // Record login session once per browser session
        let sid = '';
        try {
          sid = sessionStorage.getItem(SESSION_ID_STORAGE_KEY) || '';
        } catch {
          // ignore
        }
        if (!sid) {
          sid = generateSafeId('ses');
          try {
            sessionStorage.setItem(SESSION_ID_STORAGE_KEY, sid);
          } catch {
            // ignore
          }
          await recordLoginSession({
            sessionId: sid,
            role: resolvedRole,
            firmId: resolvedFirmId,
            twoFactorVerified: false,
          });
        }
        setCurrentSessionId(sid);
      } else {
        setRequestedRole(intent?.requestedRole || 'client');
      }
    } catch (profileErr) {
      console.warn('User profile sync skipped:', profileErr);
    }

    setAuthReady(true);
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      syncUserSession(fbUser);
    });
    return unsub;
  }, []);

  const clearAuthMessages = () => {
    setAuthError('');
    setAuthNotice('');
  };

  const signInWithGoogle = async (
    signupRequestedRole?: RequestedAccountRole,
    designation?: string
  ) => {
    setAuthError('');
    setAuthNotice('');
    setSigningIn(true);
    try {
      if (signupRequestedRole) {
        saveSignupIntent({
          requestedRole: signupRequestedRole,
          designation:
            designation ||
            (signupRequestedRole === 'ca' ? 'Senior CA' : 'Client Portal User'),
        });
      }
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      clearSignupIntent();
      const msg = formatAuthError(err);
      if (msg) setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    setAuthError('');
    setAuthNotice('');
    setSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    } catch (err) {
      const msg = formatAuthError(err);
      if (msg) setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const signUpWithEmail = async (
    fullName: string,
    email: string,
    password: string,
    accountType: RequestedAccountRole,
    designation?: string
  ) => {
    setAuthError('');
    setAuthNotice('');
    setSigningIn(true);
    const normalizedEmail = email.trim().toLowerCase();
    try {
      saveSignupIntent({
        email: normalizedEmail,
        requestedRole: accountType,
        designation:
          designation || (accountType === 'ca' ? 'Senior CA' : 'Client Portal User'),
      });
      const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
      const cleanName = clampStr(fullName, 80);
      if (cleanName) {
        await updateProfile(cred.user, { displayName: cleanName });
      }
      await sendEmailVerification(cred.user);
      setRequestedRole(accountType);
      setAuthNotice(
        accountType === 'ca'
          ? `CA Firm Staff account created! Verify your email (${normalizedEmail}) to submit your staff access request for Firm Admin approval.`
          : `Client Portal account created! Verify your email (${normalizedEmail}) to open your client portal.`
      );
    } catch (err) {
      clearSignupIntent();
      const msg = formatAuthError(err);
      if (msg) setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const sendPasswordReset = async (email: string): Promise<boolean> => {
    setAuthError('');
    setAuthNotice('');
    setSigningIn(true);
    try {
      await sendPasswordResetEmail(auth, email.trim().toLowerCase());
      setAuthNotice(
        `If an account exists for ${email.trim().toLowerCase()}, a password reset link has been sent.`
      );
      return true;
    } catch (err) {
      const msg = formatAuthError(err);
      if (msg) setAuthError(msg);
      return false;
    } finally {
      setSigningIn(false);
    }
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) return;
    setAuthError('');
    setAuthNotice('');
    setSigningIn(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthNotice(`Verification link re-sent to ${auth.currentUser.email}.`);
    } catch (err) {
      const msg = formatAuthError(err);
      if (msg) setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const reloadUser = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    setSigningIn(true);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      await syncUserSession(auth.currentUser);
      return Boolean(auth.currentUser.emailVerified);
    } finally {
      setSigningIn(false);
    }
  };

  const switchRequestedAccountType = async (
    nextRole: RequestedAccountRole,
    designation?: string
  ) => {
    if (!auth.currentUser || !auth.currentUser.emailVerified) return;
    setSigningIn(true);
    setAuthError('');
    try {
      const nextDesignation =
        designation || (nextRole === 'ca' ? 'Senior CA' : 'Client Portal User');
      await updateOwnRequestedRole(auth.currentUser.uid, nextRole, nextDesignation);
      setRequestedRole(nextRole);
      const updated = await getUserProfile(auth.currentUser.uid);
      setUserProfile(updated);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to update your account request type.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const logout = async () => {
    clearAuthMessages();
    clearSignupIntent();
    if (currentSessionId) {
      await markSessionSignedOut(currentSessionId);
      try {
        sessionStorage.removeItem(SESSION_ID_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    await signOut(auth);
  };

  const isFirmStaff = FIRM_STAFF_ROLES.includes(role);
  const isBootstrapAdmin =
    Boolean(user?.email && user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified);
  const isFirmAdmin = isBootstrapAdmin || role === 'owner' || role === 'admin';
  const firmId = adminAccessRecord?.firmId || DEFAULT_FIRM_ID;

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        role,
        requestedRole,
        userProfile,
        adminAccessRecord,
        firmId,
        currentSessionId,
        isFirmStaff,
        isFirmAdmin,
        isBootstrapAdmin,
        signingIn,
        authError,
        authNotice,
        clearAuthMessages,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        resendVerificationEmail,
        reloadUser,
        switchRequestedAccountType,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
