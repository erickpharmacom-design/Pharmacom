import { FormEvent, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck
} from 'lucide-react';
import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';
import { login } from '@/services/auth.service';
import pharmacomSportsLogo from '@/assets/brand/pharmacom-sports-logo.svg';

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
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    setLoading(true);

    login(email, password)
      .then((result) => {
        setFeedback(result.message || 'Login efetuado');
        if (result.access_token) {
          window.sessionStorage.setItem('pharmacom_access_token', result.access_token);
          window.sessionStorage.setItem('pharmacom_refresh_token', result.refresh_token || '');
          window.sessionStorage.setItem('pharmacom_session_id', result.session_id || '');
          window.sessionStorage.setItem('pharmacom_user_id', result.user_id || '');
          window.sessionStorage.setItem('pharmacom_user_email', email.trim());
          window.sessionStorage.setItem('pharmacom_user_name', deriveNameFromEmail(email));
          navigate('/dashboard', { replace: true });
        }
      })
      .catch((err: Error) => {
        setError(err.message || 'Login inválido.');
      })
      .finally(() => setLoading(false));
  };

  return (
    <div className="min-h-screen bg-background font-sans text-text-primary overflow-hidden selection:bg-primary/30">
      <div className="fixed inset-0 z-0">
        <div className="absolute inset-0 technical-grid" />
        <div className="absolute inset-0 bg-gradient-to-tr from-background via-transparent to-primary/5" />
      </div>

      <div className="relative z-10 min-h-screen flex items-center justify-center p-6">
        <main className="w-full flex items-center justify-center">
          <div className="w-full max-w-[420px]">
            <div className="command-card metallic-border rounded-xl p-10 relative overflow-hidden">
              <div className="text-center mb-10">
                <div className="flex justify-center items-center">
                  <img
                    src={pharmacomSportsLogo}
                    alt="Pharmacom Sports"
                    className="w-[260px] h-auto object-contain"
                  />
                </div>
              </div>

              <form className="space-y-8" onSubmit={handleSubmit}>
                <div className="space-y-3">
                  <label className="text-[10px] font-bold tracking-[0.2em] text-[#bfc7d2] uppercase ml-1">
                    E-mail corporativo
                  </label>
                  <div className="relative group">
                    <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-[#c3c7cb] h-[18px] w-[18px] group-focus-within:text-primary transition-colors" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="usuario@pharmacom.com"
                      className="w-full bg-[#121212] border border-[#3f4851]/30 rounded-lg py-3.5 pl-12 pr-4 text-sm text-[#dfe2eb] focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary transition-all placeholder:text-[#c3c7cb]/20"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="text-[10px] font-bold tracking-[0.2em] text-[#bfc7d2] uppercase ml-1">
                    Senha
                  </label>
                  <div className="relative group">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-[#c3c7cb] h-[18px] w-[18px] group-focus-within:text-primary transition-colors" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="********"
                      className="w-full bg-[#121212] border border-[#3f4851]/30 rounded-lg py-3.5 pl-12 pr-12 text-sm text-[#dfe2eb] focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary transition-all placeholder:text-[#c3c7cb]/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((current) => !current)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-[#c3c7cb]/40 hover:text-primary transition-colors"
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className={clsx(
                    'w-full bg-gradient-to-r from-primary to-[#2D8FD9] hover:from-[#4FB9FF] hover:to-primary text-[#003352]',
                    'font-extrabold text-xs tracking-[0.2em] py-4 rounded-lg flex items-center justify-center gap-3',
                    'transition-all active:scale-[0.98] glow-effect uppercase',
                    loading && 'opacity-80 cursor-wait'
                  )}
                >
                  Entrar no hub
                  <ArrowRight className="h-[18px] w-[18px]" />
                </button>

                {error && (
                  <div className="flex items-center gap-2 text-sm text-rose-200 bg-rose-500/10 border border-rose-500/30 rounded-lg p-3">
                    <AlertCircle className="h-4 w-4" />
                    {error}
                  </div>
                )}
                {feedback && (
                  <div className="flex items-center gap-2 text-sm text-emerald-200 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-3">
                    <ShieldCheck className="h-4 w-4" />
                    {feedback}
                  </div>
                )}
              </form>
            </div>
          </div>
        </main>
      </div>

    </div>
  );
};

export default LoginPage;
