import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Dumbbell,
  Eye,
  EyeOff,
  FlaskConical,
  LoaderCircle,
  Lock,
  Mail,
  Pill,
  ShieldCheck
} from 'lucide-react';
import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';
import { animate } from 'animejs';
import { login } from '@/services/auth.service';
import loginTransitionVideo from '@/assets/video/pharmacom-labs-logo-animation.mp4';
import mobileLoginTransitionVideo from '@/assets/video/pharmacom-labs-logo-animation-mobile.mp4';
import AnimatedLogo from './AnimatedLogo';
import LoginVectorTraces from './LoginVectorTraces';

const VIDEO_TRANSITION_TIMEOUT_MS = 8000;
const FALLBACK_TRANSITION_MS = 950;
const REDUCED_MOTION_TRANSITION_MS = 180;
const MOBILE_VIEWPORT_QUERY = '(max-width: 767px)';

const waitForFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

const waitForDelay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

const playTransitionVideo = (video: HTMLVideoElement | null) =>
  new Promise<boolean>((resolve) => {
    if (!video) {
      resolve(false);
      return;
    }

    let settled = false;
    const finish = (success: boolean) => {
      if (settled) return;
      settled = true;
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('error', onError);
      window.clearTimeout(safetyTimer);
      resolve(success);
    };

    const onEnded = () => finish(true);
    const onError = () => finish(false);
    // Never let a stalled video block navigation indefinitely.
    const safetyTimer = window.setTimeout(() => finish(false), VIDEO_TRANSITION_TIMEOUT_MS);

    video.addEventListener('ended', onEnded);
    video.addEventListener('error', onError);

    video.currentTime = 0;
    video.play().catch(() => finish(false));
  });

const deriveNameFromEmail = (value: string) => {
  const localPart = value.split('@')[0] || '';
  const cleaned = localPart.replace(/[._-]+/g, ' ').trim();
  if (!cleaned) return 'Usuário';

  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
};

const LoginPage = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [videoErrored, setVideoErrored] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() => window.matchMedia(MOBILE_VIEWPORT_QUERY).matches);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const transitionVideoRef = useRef<HTMLVideoElement>(null);
  const transitionVideoSource = isMobileViewport ? mobileLoginTransitionVideo : loginTransitionVideo;

  useEffect(() => {
    const mobileViewport = window.matchMedia(MOBILE_VIEWPORT_QUERY);
    const updateViewport = () => setIsMobileViewport(mobileViewport.matches);

    updateViewport();
    mobileViewport.addEventListener('change', updateViewport);
    return () => mobileViewport.removeEventListener('change', updateViewport);
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    setLoading(true);

    const prefersReducedMotionForSubmit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReducedMotionForSubmit && submitButtonRef.current) {
      animate(submitButtonRef.current, {
        scale: [1, 0.94, 1.03, 1],
        duration: 420,
        ease: 'outElastic(1, .6)',
        onComplete: () => {
          if (submitButtonRef.current) submitButtonRef.current.style.transform = '';
        }
      });
    }

    try {
      const result = await login(email, password);
      setFeedback(result.message || 'Login efetuado');

      if (!result.access_token) return;

      window.localStorage.setItem('pharmacom_access_token', result.access_token);
      window.localStorage.setItem('pharmacom_refresh_token', result.refresh_token || '');
      window.localStorage.setItem('pharmacom_session_id', result.session_id || '');
      window.localStorage.setItem('pharmacom_user_id', result.user_id || '');
      window.localStorage.setItem('pharmacom_user_email', email.trim());
      window.localStorage.setItem('pharmacom_user_name', deriveNameFromEmail(email));

      setVideoErrored(false);
      setTransitioning(true);
      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion) {
        await waitForDelay(REDUCED_MOTION_TRANSITION_MS);
      } else {
        await waitForFrame();
        const played = await playTransitionVideo(transitionVideoRef.current);
        if (!played) {
          await waitForDelay(FALLBACK_TRANSITION_MS);
        }
      }

      navigate('/dashboard', { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Login inválido.';
      setError(message || 'Login inválido.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-view min-h-screen overflow-hidden bg-background font-sans text-text-primary selection:bg-primary/30">
      <div className="fixed inset-0 z-0">
        <div className="login-bg-grid absolute inset-0 technical-grid" />
        <div className="login-bg-glow absolute inset-0 bg-gradient-to-tr from-background via-transparent to-primary/5" />
        <div className="login-bg-premium absolute inset-0 pointer-events-none" aria-hidden="true">
          <LoginVectorTraces />
          <div className="login-aurora login-aurora-1" />
          <div className="login-aurora login-aurora-2" />
          <div className="login-orb login-orb-1" />
          <div className="login-orb login-orb-2" />
          <div className="login-orb login-orb-3" />
          <div className="login-floating login-floating-1">
            <Pill className="h-6 w-6" />
          </div>
          <div className="login-floating login-floating-2">
            <FlaskConical className="h-6 w-6" />
          </div>
          <div className="login-floating login-floating-3">
            <Dumbbell className="h-6 w-6" />
          </div>
          <div className="login-grain" />
        </div>
      </div>

      <div className="relative z-10 flex min-h-screen items-center justify-center p-6">
        <main className="flex w-full items-center justify-center">
          <div className="w-full max-w-[460px]">
            <div className="login-card relative overflow-hidden rounded-2xl p-8 sm:p-10">
              <div className="mb-10 text-center">
                <div className="flex items-center justify-center">
                  <AnimatedLogo className="h-auto w-[260px] object-contain sm:w-[278px]" />
                </div>
                <p className="mt-4 text-xs uppercase tracking-[0.18em] text-[#9eb4cd]">
                  gestão inteligente de catálogo e estoque
                </p>
              </div>

              <form className="space-y-8" onSubmit={handleSubmit}>
                <div className="space-y-3">
                  <label className="ml-1 text-[10px] font-bold uppercase tracking-[0.2em] text-[#bfc7d2]">
                    E-mail corporativo
                  </label>
                  <div className="group relative">
                    <Mail className="absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#c3c7cb] transition-colors group-focus-within:text-primary" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="usuario@pharmacom.com"
                      className="w-full rounded-xl border border-white/15 bg-[#111825]/78 py-3.5 pl-12 pr-4 text-sm text-[#e4edf9] transition-all placeholder:text-[#99aec8]/40 focus:border-primary/80 focus:outline-none focus:ring-2 focus:ring-primary/35"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="ml-1 text-[10px] font-bold uppercase tracking-[0.2em] text-[#bfc7d2]">
                    Senha
                  </label>
                  <div className="group relative">
                    <Lock className="absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#c3c7cb] transition-colors group-focus-within:text-primary" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="********"
                      className="w-full rounded-xl border border-white/15 bg-[#111825]/78 py-3.5 pl-12 pr-12 text-sm text-[#e4edf9] transition-all placeholder:text-[#99aec8]/40 focus:border-primary/80 focus:outline-none focus:ring-2 focus:ring-primary/35"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((current) => !current)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-[#c3c7cb]/40 transition-colors hover:text-primary"
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
                    </button>
                  </div>
                </div>

                <button
                  ref={submitButtonRef}
                  type="submit"
                  disabled={loading}
                  className={clsx(
                    'w-full bg-gradient-to-r from-[#47b9ff] via-primary to-[#2c84cc] text-[#042841]',
                    'flex items-center justify-center gap-3 rounded-xl py-4 text-xs font-extrabold uppercase tracking-[0.2em]',
                    'login-cta transition-all active:scale-[0.99]',
                    loading && 'cursor-wait opacity-80'
                  )}
                >
                  Entrar no hub
                  {loading ? (
                    <LoaderCircle className="h-[18px] w-[18px] animate-spin" aria-hidden="true" />
                  ) : (
                    <ArrowRight className="h-[18px] w-[18px]" aria-hidden="true" />
                  )}
                </button>

                {error && (
                  <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
                    <AlertCircle className="h-4 w-4" />
                    {error}
                  </div>
                )}
                {feedback && (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
                    <ShieldCheck className="h-4 w-4" />
                    {feedback}
                  </div>
                )}
              </form>
            </div>
          </div>
        </main>
      </div>

      <div
        className={clsx('login-hub-transition', transitioning && 'is-visible')}
        role={transitioning ? 'status' : undefined}
        aria-live={transitioning ? 'polite' : undefined}
        aria-label={transitioning ? 'Preparando seu Hub' : undefined}
        aria-hidden={!transitioning}
      >
          {videoErrored && <div className="login-hub-transition__beam" aria-hidden="true" />}
          <video
            ref={transitionVideoRef}
            className={clsx('login-hub-transition__video', videoErrored && 'hidden')}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            aria-hidden="true"
            src={transitionVideoSource}
            onError={() => setVideoErrored(true)}
          />
      </div>
    </div>
  );
};

export default LoginPage;


