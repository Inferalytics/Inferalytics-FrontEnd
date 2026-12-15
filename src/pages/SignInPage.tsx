import React, { useState } from 'react';
import { useSignIn } from '@clerk/clerk-react';
import { useNavigate, Link } from 'react-router-dom';
import { Sparkles, Eye, EyeOff } from 'lucide-react';
import AuthLayout from '../components/layout/AuthLayout';
import { AuthError, AuthSubmit } from '../components/v4/AuthForm';
import { afterExit } from '../lib/motion';

export default function SignInPage() {
  const { isLoaded, signIn, setActive } = useSignIn();
  const navigate = useNavigate();

  React.useEffect(() => {
    sessionStorage.removeItem('has_seen_talk_intro');
  }, []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [needsSecondFactor, setNeedsSecondFactor] = useState(false);
  const [code, setCode] = useState('');

  const completeSignIn = async (createdSessionId: string | null) => {
    if (!setActive || !createdSessionId) return;
    setLeaving(true);
    await afterExit(260);
    await setActive({ session: createdSessionId });
    navigate('/');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoaded) return;

    setError('');
    setLoading(true);

    try {
      const result = await signIn.create({
        identifier: email,
        password: password,
      });

      if (result.status === 'complete') {
        await completeSignIn(result.createdSessionId);
      } else if (result.status === 'needs_second_factor') {
        await signIn.prepareSecondFactor({ strategy: 'email_code' });
        setNeedsSecondFactor(true);
      } else {
        setError('Verification or additional steps required.');
      }
    } catch (err: any) {
      setLeaving(false);
      setError(err.errors?.[0]?.message || 'Invalid email or password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoaded) return;

    setError('');
    setLoading(true);

    try {
      const result = await signIn.attemptSecondFactor({
        strategy: 'email_code',
        code,
      });

      if (result.status === 'complete') {
        await completeSignIn(result.createdSessionId);
      } else {
        setError('Verification or additional steps required.');
      }
    } catch (err: any) {
      setLeaving(false);
      setError(err.errors?.[0]?.message || 'Invalid or expired code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  if (needsSecondFactor) {
    return (
      <AuthLayout leaving={leaving}>
        <div className="w-full flex flex-col gap-6 px-2 md:px-4">
          <div className="flex flex-col gap-2">
            <h2 className="text-[24px] font-bold text-ink leading-tight tracking-tight font-sans">
              Check your email
            </h2>
            <p className="text-[13px] text-warm-muted leading-relaxed">
              Enter the verification code sent to {email}
            </p>
          </div>

          <AuthError message={error} />

          <form onSubmit={handleVerifyCode} className="v-fade-in flex flex-col gap-4.5">
            <div className="flex flex-col gap-1.5">
              <label className="text-[12.5px] font-semibold text-ink pl-0.5">
                Verification Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                className="w-full px-3 py-2.5 border border-warm-border bg-white rounded-xl text-[12.5px] text-warm-text placeholder-warm-muted/50 focus:outline-none focus:border-brand-indigo focus:ring-1 focus:ring-ring transition-all"
              />
            </div>

            <AuthSubmit loading={loading} disabled={!isLoaded} busyLabel="Checking the code…">Verify</AuthSubmit>
          </form>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout leaving={leaving}>
      <div className="w-full flex flex-col gap-6 px-2 md:px-4">

        {/* Header / Welcoming titles */}
        <div className="flex flex-col gap-1.5">
          <h2 className="text-[24px] sm:text-[26px] font-bold text-warm-text leading-tight tracking-tight">
            Welcome back
          </h2>
          <p className="text-[13px] text-warm-muted leading-relaxed">
            Enter your credentials to access your decision workspace
          </p>
        </div>

        {/* Error Notification */}
        <AuthError message={error} />

        {/* Form elements */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-[12.5px] font-semibold text-ink pl-0.5">
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="robert@company.com"
              className="w-full px-3.5 py-2.5 border border-warm-border bg-white rounded-xl text-[13px] text-warm-text placeholder:text-warm-muted/50 focus:outline-none focus:border-[#0E6BD8] focus:ring-2 focus:ring-[#0E6BD8]/20 transition-all font-sans"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-center pl-0.5">
              <label className="text-[12.5px] font-semibold text-ink">
                Password
              </label>
              <Link to="/forgot-password" className="text-[11px] text-[#0E6BD8] font-bold hover:underline">
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-3.5 pr-10 py-2.5 border border-warm-border bg-white rounded-xl text-[13px] text-warm-text placeholder:text-warm-muted/50 focus:outline-none focus:border-[#0E6BD8] focus:ring-2 focus:ring-[#0E6BD8]/20 transition-all font-sans"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-warm-muted hover:text-warm-text focus:outline-none cursor-pointer flex items-center justify-center"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <AuthSubmit loading={loading} disabled={!isLoaded} busyLabel="Signing in…">Sign In</AuthSubmit>
        </form>

        <div className="text-[12.5px] text-warm-muted border-t border-warm-border/60 pt-5">
          Don't have an account?{' '}
          <Link to="/sign-up" className="text-[#0E6BD8] font-bold hover:underline">
            Sign up
          </Link>
        </div>

      </div>
    </AuthLayout>
  );
}
