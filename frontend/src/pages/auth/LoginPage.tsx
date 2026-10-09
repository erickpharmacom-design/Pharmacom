import { FormEvent, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, LoaderCircle } from 'lucide-react';
import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';
import { login } from '@/services/auth.service';
import loginTransitionVideo from '@/assets/video/pharmacom-labs-logo-animation.mp4';
import mobileLoginTransitionVideo from '@/assets/video/pharmacom-labs-logo-animation-mobile.mp4';
import AnimatedLogo from './AnimatedLogo';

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

  const fieldCls =
    'h-11 w-full rounded-lg bg-white/[0.045] px-3.5 text-[15px] text-text-primary placeholder:text-text-muted transition-colors hover:bg-white/[0.07] focus:bg-white/[0.07] focus:outline-none focus:ring-1 focus:ring-primary/60';

  // Uma coluna de 340px: logo, título e subtítulo centralizados; campos e botão na largura
  // toda, com rótulos à esquerda. O bloco fica um pouco acima do centro (centro óptico).
  return (
    <div className="login-view flex min-h-[100dvh] flex-col bg-background font-sans text-text-primary selection:bg-primary/30">
      <main className="flex flex-1 items-center justify-center px-6 pb-[max(14vh,3rem)] pt-12">
        <div className="w-full max-w-[340px]">
          <div className="flex flex-col items-center text-center">
            <AnimatedLogo className="h-auto w-[152px]" />

            <h1 className="mt-10 text-[1.625rem] font-semibold leading-tight tracking-[-0.02em] text-text-primary">
              Acessar o Hub
            </h1>
            <p className="mt-2 text-sm text-text-secondary">Entre com seu e-mail e senha.</p>
          </div>

          <form className="mt-8" onSubmit={handleSubmit}>
            <div className="space-y-5">
              <label className="block">
                <span className="mb-2 block text-[13px] text-text-secondary">E-mail</span>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  autoFocus
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="nome@pharmacom.com"
                  className={fieldCls}
                />
              </label>

              <label className="block">
                <span className="mb-2 block text-[13px] text-text-secondary">Senha</span>
                <span className="relative block">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className={clsx(fieldCls, 'pr-11')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-text-muted transition-colors hover:text-text-primary"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </span>
              </label>
            </div>

            {error ? (
              <p className="mt-4 text-sm text-danger" role="alert">
                {error}
              </p>
            ) : null}
            {feedback && !error ? (
              <p className="mt-4 text-sm text-text-secondary" role="status">
                {feedback}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={loading}
              className={clsx(
                'mt-8 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary text-[15px] font-medium text-on-primary transition-colors hover:bg-primary-hover active:bg-primary-dark',
                loading && 'cursor-wait'
              )}
            >
              {loading ? (
                <>
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Entrando…
                </>
              ) : (
                'Entrar'
              )}
            </button>
          </form>
        </div>
      </main>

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
