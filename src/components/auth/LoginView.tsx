import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  FileCheck2,
  Users,
  ArrowRight,
  Eye,
  EyeOff,
  Check,
  Mail,
  Lock,
  User as UserIcon,
  AlertCircle,
  Building2,
  Briefcase,
  Info,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  evaluatePasswordStrength,
  validateEmail,
  validateFullName,
  validateSigninPassword,
  validateSignupPassword,
} from '../../lib/validators';
import type { RequestedAccountRole, StaffRole } from '../../types';

type AuthMode = 'signin' | 'signup' | 'reset';

interface FieldErrors {
  fullName?: string | null;
  email?: string | null;
  password?: string | null;
  confirmPassword?: string | null;
}

const FIRM_DESIGNATIONS: StaffRole[] = [
  'Senior CA',
  'Manager',
  'Partner',
  'Article Assistant',
  'Tax Executive',
  'Audit Executive',
];

export function LoginView() {
  const {
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    signingIn,
    authError,
    authNotice,
    clearAuthMessages,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('signin');
  const [accountType, setAccountType] = useState<RequestedAccountRole>('client');
  const [firmDesignation, setFirmDesignation] = useState<StaffRole>('Senior CA');
  const [imgFailed, setImgFailed] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);

  const passwordChecks = useMemo(() => evaluatePasswordStrength(password), [password]);

  const errors = useMemo<FieldErrors>(() => {
    const errs: FieldErrors = {};
    errs.email = validateEmail(email);
    if (mode === 'signup') {
      errs.fullName = validateFullName(fullName);
      errs.password = validateSignupPassword(password);
      if (!confirmPassword) {
        errs.confirmPassword = 'Please confirm your password.';
      } else if (confirmPassword !== password) {
        errs.confirmPassword = 'Passwords do not match.';
      }
    } else if (mode === 'signin') {
      errs.password = validateSigninPassword(password);
    }
    return errs;
  }, [mode, fullName, email, password, confirmPassword]);

  const isFormValid = useMemo(() => {
    if (mode === 'reset') return !errors.email;
    if (mode === 'signin') return !errors.email && !errors.password;
    return !errors.fullName && !errors.email && !errors.password && !errors.confirmPassword;
  }, [mode, errors]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setSubmitted(false);
    setTouched({});
    clearAuthMessages();
  };

  const showError = (field: keyof FieldErrors): string | null => {
    if (!submitted && !touched[field]) return null;
    return errors[field] || null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    clearAuthMessages();
    if (!isFormValid) return;

    if (mode === 'signin') {
      await signInWithEmail(email, password);
    } else if (mode === 'signup') {
      await signUpWithEmail(
        fullName,
        email,
        password,
        accountType,
        accountType === 'ca' ? firmDesignation : 'Client Portal User'
      );
    } else {
      await sendPasswordReset(email);
    }
  };

  const handleGoogleClick = () => {
    if (mode === 'signup') {
      signInWithGoogle(
        accountType,
        accountType === 'ca' ? firmDesignation : 'Client Portal User'
      );
    } else {
      signInWithGoogle();
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12">
      {/* Left Architectural Editorial Panel */}
      <div className="relative hidden lg:flex lg:col-span-7 bg-slate-900 overflow-hidden flex-col justify-between p-12 text-white">
        {!imgFailed ? (
          <img
            src="/src/assets/images/firm_hero_architecture_1796449084469.jpg"
            alt="Chartered accountancy boardroom interior"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-right opacity-55"
          />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-tr from-slate-950/95 via-slate-950/75 to-slate-900/45" />

        <div className="relative z-10 flex items-center justify-between">
          <span className="font-display text-xl font-bold tracking-tight text-white">LedgerAxis</span>
          <span className="text-xs text-slate-300">Chartered Accountancy Practice Suite</span>
        </div>

        <div className="relative z-10 max-w-xl">
          <p className="text-sm font-medium text-teal-300 mb-3">
            Practice Management · Client Self-Service · AI Document Verification
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight leading-tight text-white mb-5">
            Structured compliance and document workflows for modern CA firms.
          </h1>
          <p className="text-base text-slate-300 leading-relaxed mb-10">
            Centralize statutory registrations, multi-GSTIN client records, compliance calendars,
            team task workflows, and mobile-ready client portals in one secure workspace.
          </p>

          <div className="grid grid-cols-3 gap-6 pt-8 border-t border-white/15">
            <div>
              <div className="flex items-center gap-2 text-teal-300 mb-1.5">
                <Users className="w-4 h-4" />
                <span className="text-xs font-medium">Client Registry</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Multi-GSTIN profiles, FY ledgers, Excel bulk import & duplicate guards.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 text-teal-300 mb-1.5">
                <FileCheck2 className="w-4 h-4" />
                <span className="text-xs font-medium">AI OCR & Compliance</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Extract PAN/GSTIN, flag scan issues, track GST/TDS/ITR/ROC deadlines & team tasks.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 text-teal-300 mb-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span className="text-xs font-medium">Client Portal</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Mobile-friendly uploads, compliance deadlines, invoices & query threads.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-400">
          Encrypted cloud storage · Role-based firm & client isolation
        </div>
      </div>

      {/* Right Sign-In / Sign-Up Column */}
      <div className="lg:col-span-5 flex flex-col justify-center px-6 py-8 sm:px-12 lg:px-14 bg-white overflow-y-auto">
        <div className="w-full max-w-md mx-auto">
          <div className="lg:hidden mb-6">
            <span className="font-display text-xl font-bold tracking-tight text-slate-900">LedgerAxis</span>
          </div>

          {/* Mode Tabs */}
          {mode !== 'reset' ? (
            <div className="flex border-b border-slate-200 mb-5">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className={`flex-1 pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                  mode === 'signin'
                    ? 'border-teal-700 text-teal-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className={`flex-1 pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
                  mode === 'signup'
                    ? 'border-teal-700 text-teal-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Create Account
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="text-xs font-medium text-teal-700 hover:underline mb-4 cursor-pointer"
            >
              ← Back to Sign In
            </button>
          )}

          <h2 className="font-display text-2xl font-semibold text-slate-900 tracking-tight mb-1">
            {mode === 'signin'
              ? 'Sign in to your workspace'
              : mode === 'signup'
                ? 'Choose your account type'
                : 'Reset your password'}
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed mb-5">
            {mode === 'signin'
              ? 'Your role (CA Firm Staff or Client Portal) is detected automatically from your account.'
              : mode === 'signup'
                ? 'Tell us whether you are registering as a Client or as CA Firm Staff.'
                : 'Enter your registered email address and we will send a password reset link.'}
          </p>

          {/* Explicit Account Type Selector on Create Account */}
          {mode === 'signup' && (
            <div className="mb-5 space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Account type">
                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === 'client'}
                  onClick={() => setAccountType('client')}
                  className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    accountType === 'client'
                      ? 'border-teal-700 bg-teal-50/70 ring-1 ring-teal-700'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <Building2
                      className={`w-4 h-4 ${
                        accountType === 'client' ? 'text-teal-700' : 'text-slate-400'
                      }`}
                    />
                    {accountType === 'client' && (
                      <span className="w-4 h-4 rounded-full bg-teal-700 text-white flex items-center justify-center">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-slate-900">Client Portal</div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    Business owner or taxpayer invited by a CA firm.
                  </p>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === 'ca'}
                  onClick={() => setAccountType('ca')}
                  className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    accountType === 'ca'
                      ? 'border-teal-700 bg-teal-50/70 ring-1 ring-teal-700'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <Briefcase
                      className={`w-4 h-4 ${
                        accountType === 'ca' ? 'text-teal-700' : 'text-slate-400'
                      }`}
                    />
                    {accountType === 'ca' && (
                      <span className="w-4 h-4 rounded-full bg-teal-700 text-white flex items-center justify-center">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-slate-900">CA Firm Staff</div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    CA, manager, or team member (needs admin approval).
                  </p>
                </button>
              </div>

              <div className="flex items-start gap-2 px-3 py-2 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-600">
                <Info className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
                {accountType === 'client' ? (
                  <span>
                    Sign up using the <strong>exact email address</strong> your CA firm added to your
                    client profile so your filings and documents appear automatically.
                  </span>
                ) : (
                  <span>
                    For client data security, new <strong>CA Firm Staff</strong> accounts start in
                    pending review until your Firm Admin approves access inside Tasks &amp; Team.
                  </span>
                )}
              </div>
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="mb-4 p-3.5 rounded-md bg-red-50 border border-red-200 text-sm text-red-800 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {authNotice && (
            <div
              role="status"
              className="mb-4 p-3.5 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-900"
            >
              {authNotice}
            </div>
          )}

          {/* Email / Password Form */}
          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            {mode === 'signup' && (
              <div className={accountType === 'ca' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
                <div>
                  <label htmlFor="auth-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-fullname"
                      type="text"
                      autoComplete="name"
                      maxLength={80}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      onBlur={() => setTouched((t) => ({ ...t, fullName: true }))}
                      placeholder={accountType === 'ca' ? 'e.g. CA Priya Nair' : 'e.g. Rohan Deshmukh'}
                      aria-invalid={Boolean(showError('fullName'))}
                      className={`w-full pl-9 pr-3 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 ${
                        showError('fullName')
                          ? 'border-red-400 focus:ring-red-500 bg-red-50/30'
                          : 'border-slate-300 focus:ring-teal-600'
                      }`}
                    />
                  </div>
                  {showError('fullName') && (
                    <p className="mt-1 text-xs text-red-700">{showError('fullName')}</p>
                  )}
                </div>

                {accountType === 'ca' && (
                  <div>
                    <label htmlFor="auth-designation" className="block text-xs font-medium text-slate-700 mb-1">
                      Firm Designation
                    </label>
                    <select
                      id="auth-designation"
                      value={firmDesignation}
                      onChange={(e) => setFirmDesignation(e.target.value as StaffRole)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      {FIRM_DESIGNATIONS.map((roleOpt) => (
                        <option key={roleOpt} value={roleOpt}>
                          {roleOpt}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 mb-1">
                {mode === 'signup' && accountType === 'ca'
                  ? 'Work Email Address *'
                  : mode === 'signup'
                    ? 'Client Portal Email Address *'
                    : 'Email Address *'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => setTouched((t) => ({ ...t, email: true }))}
                  placeholder={
                    mode === 'signup' && accountType === 'ca'
                      ? 'ca.name@yourfirm.in'
                      : 'name@company.in'
                  }
                  aria-invalid={Boolean(showError('email'))}
                  className={`w-full pl-9 pr-3 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 ${
                    showError('email')
                      ? 'border-red-400 focus:ring-red-500 bg-red-50/30'
                      : 'border-slate-300 focus:ring-teal-600'
                  }`}
                />
              </div>
              {showError('email') && (
                <p className="mt-1 text-xs text-red-700">{showError('email')}</p>
              )}
            </div>

            {mode !== 'reset' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700">
                    Password *
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                    placeholder={mode === 'signup' ? 'Create a strong password' : 'Enter your password'}
                    aria-invalid={Boolean(showError('password'))}
                    className={`w-full pl-9 pr-10 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 ${
                      showError('password')
                        ? 'border-red-400 focus:ring-red-500 bg-red-50/30'
                        : 'border-slate-300 focus:ring-teal-600'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {showError('password') && (
                  <p className="mt-1 text-xs text-red-700">{showError('password')}</p>
                )}

                {mode === 'signup' && (
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                    {[
                      { ok: passwordChecks.minLength, label: '8+ characters' },
                      { ok: passwordChecks.hasUpper, label: 'Uppercase (A–Z)' },
                      { ok: passwordChecks.hasLower, label: 'Lowercase (a–z)' },
                      { ok: passwordChecks.hasNumber, label: 'Number (0–9)' },
                      { ok: passwordChecks.hasSpecial, label: 'Symbol (!@#$)' },
                    ].map((req) => (
                      <div
                        key={req.label}
                        className={`flex items-center gap-1 ${
                          req.ok ? 'text-emerald-700 font-medium' : 'text-slate-400'
                        }`}
                      >
                        <Check className={`w-3 h-3 ${req.ok ? 'text-emerald-600' : 'text-slate-300'}`} />
                        <span>{req.label}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-confirm-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Confirm Password *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    maxLength={128}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    onBlur={() => setTouched((t) => ({ ...t, confirmPassword: true }))}
                    placeholder="Re-enter your password"
                    aria-invalid={Boolean(showError('confirmPassword'))}
                    className={`w-full pl-9 pr-10 py-2 text-sm border rounded-md focus:outline-none focus:ring-2 ${
                      showError('confirmPassword')
                        ? 'border-red-400 focus:ring-red-500 bg-red-50/30'
                        : 'border-slate-300 focus:ring-teal-600'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {showError('confirmPassword') && (
                  <p className="mt-1 text-xs text-red-700">{showError('confirmPassword')}</p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={signingIn || !isFormValid}
              className="w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <span>
                {signingIn
                  ? 'Please wait...'
                  : mode === 'signin'
                    ? 'Sign In with Email'
                    : mode === 'signup'
                      ? accountType === 'ca'
                        ? 'Request CA Firm Staff Account'
                        : 'Create Client Portal Account'
                      : 'Send Reset Link'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {mode !== 'reset' && (
            <>
              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-xs text-slate-400 uppercase tracking-wider">or</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <button
                type="button"
                onClick={handleGoogleClick}
                disabled={signingIn}
                className="w-full flex items-center justify-center gap-3 px-5 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3c-1.08.72-2.45 1.16-4.06 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.29A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.57.38-2.29V6.62H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.09z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                <span>
                  {signingIn
                    ? 'Connecting...'
                    : mode === 'signup'
                      ? accountType === 'ca'
                        ? 'Sign up as CA Firm Staff with Google'
                        : 'Sign up as Client with Google'
                      : 'Continue with Google'}
                </span>
              </button>
            </>
          )}

          <div className="mt-6 pt-4 border-t border-slate-200 space-y-2 text-xs text-slate-500">
            <div className="flex items-start justify-between gap-4">
              <span className="font-medium text-slate-700">CA Firm Staff</span>
              <span className="text-right">Approved by Managing Partner · Full practice suite</span>
            </div>
            <div className="flex items-start justify-between gap-4">
              <span className="font-medium text-slate-700">Client Portal</span>
              <span className="text-right">Linked by email to your business profile &amp; FY files</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
