import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { ApiError, apiRequest, evaluatePasswordRequirements } from '../lib/api';
import type { AuthMode, User } from '../types';

interface AuthPagesProps {
  mode: AuthMode;
  onSwitchMode: (mode: AuthMode) => void;
  onAuthSuccess: (user: User) => void;
}

export function AuthPages({ mode, onSwitchMode, onAuthSuccess }: AuthPagesProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Change password specific fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const passwordRules = evaluatePasswordRequirements(
    mode === 'change-password' ? newPassword : password
  );
  const allPasswordRulesMet = passwordRules.every((rule) => rule.met);
  const passwordsMatch =
    mode === 'change-password'
      ? newPassword.length > 0 && newPassword === confirmNewPassword
      : password.length > 0 && password === confirmPassword;

  const switchView = (targetMode: AuthMode, keepUsername = false, banner: string | null = null) => {
    setError(null);
    setSuccessMessage(banner);
    if (!keepUsername) setUsername('');
    setPassword('');
    setConfirmPassword('');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmNewPassword(false);
    onSwitchMode(targetMode);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setError('Please enter your username.');
      return;
    }

    if (mode === 'register') {
      if (trimmedUsername.length < 3 || trimmedUsername.length > 32) {
        setError('Username must be between 3 and 32 characters.');
        return;
      }
      if (!/^[a-zA-Z0-9._-]+$/.test(trimmedUsername)) {
        setError('Username may only contain letters, numbers, dots, underscores, and hyphens.');
        return;
      }
      if (!allPasswordRulesMet) {
        setError('Please ensure your password satisfies all security requirements below.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Password and Confirm Password do not match.');
        return;
      }

      setSubmitting(true);
      try {
        const res = await apiRequest<{ user: User; message: string }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ username: trimmedUsername, password, confirmPassword }),
        });
        switchView(
          'login',
          true,
          res.message || 'Account registered successfully. You can now log in with your credentials.'
        );
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Registration failed. Please try again.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'change-password') {
      if (!currentPassword) {
        setError('Please enter your current password.');
        return;
      }
      if (!allPasswordRulesMet) {
        setError('Please ensure your new password satisfies all security requirements below.');
        return;
      }
      if (newPassword !== confirmNewPassword) {
        setError('New Password and Confirm New Password do not match.');
        return;
      }

      setSubmitting(true);
      try {
        const res = await apiRequest<{ success: boolean; message: string }>(
          '/api/auth/change-password',
          {
            method: 'POST',
            body: JSON.stringify({
              username: trimmedUsername,
              currentPassword,
              newPassword,
              confirmNewPassword,
            }),
          }
        );
        switchView(
          'login',
          true,
          res.message || 'Password updated successfully. You can now log in using your new password.'
        );
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : 'Unable to change password. Please try again.'
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Login mode
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiRequest<{ user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: trimmedUsername, password }),
      });
      onAuthSuccess(result.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`relative min-h-screen overflow-hidden flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8 ${
        mode === 'login'
          ? 'bg-gradient-to-br from-[#F4F8FF] via-[#FCFDFE] to-[#EEF8F6]'
          : 'bg-[#F7F9FC]'
      }`}
    >
      {mode === 'login' && (
        <div
          aria-hidden="true"
          className="pointer-events-none select-none fixed inset-0 overflow-hidden"
        >
          {/* Calm pastel ambient mesh: sky blue, soft lavender, and muted seafoam teal */}
          <div className="absolute -top-40 -left-32 w-[42rem] h-[42rem] rounded-full bg-[radial-gradient(circle,rgba(182,211,250,0.42)_0%,rgba(182,211,250,0)_70%)]" />
          <div className="absolute -top-28 -right-36 w-[38rem] h-[38rem] rounded-full bg-[radial-gradient(circle,rgba(218,212,248,0.34)_0%,rgba(218,212,248,0)_70%)]" />
          <div className="absolute -bottom-44 left-1/6 w-[44rem] h-[44rem] rounded-full bg-[radial-gradient(circle,rgba(176,226,217,0.34)_0%,rgba(176,226,217,0)_70%)]" />
          <div className="absolute -bottom-32 -right-24 w-[36rem] h-[36rem] rounded-full bg-[radial-gradient(circle,rgba(196,218,248,0.32)_0%,rgba(196,218,248,0)_70%)]" />

          {/* Smooth, gentle horizon curve at the bottom */}
          <svg
            className="absolute bottom-0 left-0 w-full h-[38vh] min-h-[220px]"
            xmlns="http://www.w3.org/2000/svg"
            preserveAspectRatio="none"
            viewBox="0 0 1440 320"
          >
            <defs>
              <linearGradient id="trustvault-calm-silk" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(220, 234, 252, 0.45)" />
                <stop offset="50%" stopColor="rgba(237, 236, 252, 0.35)" />
                <stop offset="100%" stopColor="rgba(214, 240, 235, 0.45)" />
              </linearGradient>
            </defs>
            <path
              d="M0,180 C380,90 780,260 1440,140 L1440,320 L0,320 Z"
              fill="url(#trustvault-calm-silk)"
            />
          </svg>
        </div>
      )}

      <div className="relative z-10 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex items-center justify-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#6B91C9] flex items-center justify-center text-white shadow-xs">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <span className="font-display text-2xl font-bold tracking-tight text-[#1D2939]">
            TrustVault
          </span>
        </div>
        <h1 className="mt-5 text-center font-display text-2xl font-semibold text-[#1D2939] text-balance">
          {mode === 'login'
            ? 'Sign in to your vault'
            : mode === 'register'
              ? 'Create your TrustVault account'
              : 'Change your password'}
        </h1>
        <p className="mt-1.5 text-center text-sm text-[#667085]">
          {mode === 'login'
            ? 'Private document storage and verified permission control.'
            : mode === 'register'
              ? 'Register an account to store, share, and audit documents securely.'
              : 'Verify your current password to set a new account password.'}
        </p>
      </div>

      <div className="relative z-10 mt-7 sm:mx-auto sm:w-full sm:max-w-md">
        <div
          className={`rounded-2xl p-6 sm:p-8 ${
            mode === 'login'
              ? 'bg-[#FFFFFF]/95 backdrop-blur-[4px] border border-[#DCE5F2] shadow-[0_20px_50px_-24px_rgba(29,41,57,0.18)]'
              : 'bg-[#FFFFFF] border border-[#E4E7EC] shadow-xs'
          }`}
        >
          {mode !== 'login' && (
            <button
              type="button"
              onClick={() => switchView('login', true)}
              className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#475467] hover:text-[#1D2939] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Login</span>
            </button>
          )}

          {successMessage && (
            <div
              role="status"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#ABEFC6] bg-[#ECFDF3] px-3.5 py-3 text-sm text-[#067647]"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMessage}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-3 text-sm text-[#B42318]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="auth-username" className="block text-sm font-medium text-[#344054] mb-1.5">
                Username
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. alex.morgan"
                  className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20 transition-colors"
                  required
                />
              </div>
              {mode === 'register' && (
                <p className="mt-1.5 text-xs text-[#667085]">
                  3–32 characters; letters, numbers, dots, underscores, or hyphens.
                </p>
              )}
            </div>

            {mode === 'change-password' && (
              <>
                <div>
                  <label
                    htmlFor="current-password"
                    className="block text-sm font-medium text-[#344054] mb-1.5"
                  >
                    Current Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="current-password"
                      name="currentPassword"
                      type={showCurrentPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter your current password"
                      className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-10 py-2.5 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20 transition-colors"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#667085] hover:text-[#344054] rounded-md cursor-pointer"
                      aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                    >
                      {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="new-password"
                    className="block text-sm font-medium text-[#344054] mb-1.5"
                  >
                    New Password
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="new-password"
                      name="newPassword"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter your new password"
                      className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-10 py-2.5 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20 transition-colors"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#667085] hover:text-[#344054] rounded-md cursor-pointer"
                      aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                    >
                      {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-[#E4E7EC] bg-[#F7F9FC] p-3.5">
                  <p className="text-xs font-semibold text-[#344054] mb-2">New password requirements</p>
                  <ul className="space-y-1.5">
                    {passwordRules.map((rule) => (
                      <li
                        key={rule.label}
                        className={`flex items-center gap-2 text-xs ${
                          rule.met ? 'text-[#16A34A] font-medium' : 'text-[#667085]'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                            rule.met
                              ? 'bg-[#ECFDF3] text-[#16A34A] border border-[#ABEFC6]'
                              : 'bg-white text-[#98A2B3] border border-[#E4E7EC]'
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" />
                        </span>
                        <span>{rule.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <label
                    htmlFor="confirm-new-password"
                    className="block text-sm font-medium text-[#344054] mb-1.5"
                  >
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="confirm-new-password"
                      name="confirmNewPassword"
                      type={showConfirmNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Re-enter your new password"
                      className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-10 py-2.5 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20 transition-colors"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmNewPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#667085] hover:text-[#344054] rounded-md cursor-pointer"
                      aria-label={
                        showConfirmNewPassword
                          ? 'Hide confirm new password'
                          : 'Show confirm new password'
                      }
                    >
                      {showConfirmNewPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {confirmNewPassword.length > 0 && (
                    <p
                      className={`mt-1.5 text-xs ${
                        passwordsMatch ? 'text-[#16A34A]' : 'text-[#D92D20]'
                      }`}
                    >
                      {passwordsMatch ? 'Passwords match' : 'Passwords do not match'}
                    </p>
                  )}
                </div>
              </>
            )}

            {mode !== 'change-password' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-password" className="block text-sm font-medium text-[#344054]">
                    Password
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchView('change-password', true)}
                      className="text-xs font-semibold text-[#537AB5] hover:text-[#3B5F96] hover:underline cursor-pointer"
                    >
                      Change Password
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-10 py-2.5 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20 transition-colors"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#667085] hover:text-[#344054] rounded-md cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'register' && (
              <>
                <div className="rounded-xl border border-[#E4E7EC] bg-[#F7F9FC] p-3.5">
                  <p className="text-xs font-semibold text-[#344054] mb-2">Password requirements</p>
                  <ul className="space-y-1.5">
                    {passwordRules.map((rule) => (
                      <li
                        key={rule.label}
                        className={`flex items-center gap-2 text-xs ${
                          rule.met ? 'text-[#16A34A] font-medium' : 'text-[#667085]'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                            rule.met
                              ? 'bg-[#ECFDF3] text-[#16A34A] border border-[#ABEFC6]'
                              : 'bg-white text-[#98A2B3] border border-[#E4E7EC]'
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" />
                        </span>
                        <span>{rule.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <label
                    htmlFor="auth-confirm-password"
                    className="block text-sm font-medium text-[#344054] mb-1.5"
                  >
                    Confirm Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#667085] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-confirm-password"
                      name="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className="w-full rounded-lg border border-[#E4E7EC] bg-white pl-10 pr-10 py-2.5 text-sm text-[#1D2939] placeholder-[#98A2B3] focus:outline-none focus:border-[#6B91C9] focus:ring-2 focus:ring-[#6B91C9]/20 transition-colors"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#667085] hover:text-[#344054] rounded-md cursor-pointer"
                      aria-label={
                        showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                      }
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  {confirmPassword.length > 0 && (
                    <p
                      className={`mt-1.5 text-xs ${
                        passwordsMatch ? 'text-[#16A34A]' : 'text-[#D92D20]'
                      }`}
                    >
                      {passwordsMatch ? 'Passwords match' : 'Passwords do not match'}
                    </p>
                  )}
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#6B91C9] hover:bg-[#537AB5] disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm py-2.5 px-4 transition-colors cursor-pointer"
            >
              {submitting
                ? mode === 'login'
                  ? 'Signing in...'
                  : mode === 'register'
                    ? 'Creating account...'
                    : 'Updating password...'
                : mode === 'login'
                  ? 'Login'
                  : mode === 'register'
                    ? 'Register'
                    : 'Change Password'}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#E4E7EC] text-center text-sm text-[#667085] space-y-2">
            {mode === 'login' && (
              <div>
                New to TrustVault?{' '}
                <button
                  type="button"
                  onClick={() => switchView('register')}
                  className="font-semibold text-[#537AB5] hover:text-[#3B5F96] hover:underline cursor-pointer"
                >
                  Create an account
                </button>
              </div>
            )}

            {mode === 'register' && (
              <div>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="font-semibold text-[#537AB5] hover:text-[#3B5F96] hover:underline cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            )}

            {mode === 'change-password' && (
              <div>
                Remembered your password?{' '}
                <button
                  type="button"
                  onClick={() => switchView('login', true)}
                  className="font-semibold text-[#537AB5] hover:text-[#3B5F96] hover:underline cursor-pointer"
                >
                  Return to Login
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
