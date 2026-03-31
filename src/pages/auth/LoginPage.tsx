import { FormEvent, useState } from 'react';
import { ArrowRight, Mail, Lock, Check, HelpCircle, Shield, Activity, Eye, AlertCircle, ShieldCheck } from 'lucide-react';
import clsx from 'clsx';
import { login } from '@/services/auth.service';
import { useNavigate } from 'react-router-dom';

const LoginPage = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    setLoading(true);
    login(email, password)
      .then((result) => {
        setFeedback(result.message || 'Login efetuado');
        if (result.access_token) {
          localStorage.setItem('pharmacom_access_token', result.access_token);
          localStorage.setItem('pharmacom_refresh_token', result.refresh_token || '');
          localStorage.setItem('pharmacom_session_id', result.session_id || '');
          localStorage.setItem('pharmacom_user_id', result.user_id || '');
          navigate('/dashboard', { replace: true });
        }
      })
      .catch((err: Error) => {
        setError(err.message || 'Login inválido.');
      })
      .finally(() => setLoading(false));
  };

  return (
    <div className="min-h-screen bg-background text-text-primary relative overflow-hidden selection:bg-primary/30">
      {/* industrial grid + bg image */ }
      <div
        className="fixed inset-0 z-0"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(63,169,245,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(63,169,245,0.03) 1px, transparent 1px)'
        }}
      />
      <div className="fixed inset-0 z-0 bg-gradient-to-tr from-surface via-transparent to-primary/5" />

      <div className="relative z-10 min-h-screen flex flex-col">
        {/* top bar */}
        <header className="flex justify-between items-center w-full px-8 py-4 bg-gradient-to-b from-[#181c22] to-[#10141a]">
          <div className="text-xl font-black tracking-tighter text-primary uppercase">PHARMACOM</div>
          <div className="flex items-center gap-6 text-xs tracking-[0.2em] uppercase text-accent-metal">
            <span className="font-semibold">Status do sistema: operacional</span>
            <Shield className="h-4 w-4 text-primary" />
          </div>
        </header>

        {/* main login canvas */}
        <main className="flex-grow flex items-center justify-center p-6">
          <div className="w-full max-w-md">
            <div className="card-surface border border-white/10 rounded-xl p-10 shadow-elevated relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-primary to-transparent opacity-60" />

              <div className="text-center mb-10">
                <div className="inline-flex items-center justify-center mb-4 h-12 w-12 rounded-full bg-primary/15 border border-primary/40">
                  <Activity className="h-6 w-6 text-primary" />
                </div>
                <h1 className="font-semibold text-2xl tracking-tight uppercase">Pharmacom Labs</h1>
                <p className="text-[10px] tracking-[0.3em] text-accent-metal uppercase">Portal de Acesso Interno</p>
              </div>

              <form className="space-y-6" onSubmit={handleSubmit}>
                <div className="space-y-2">
                  <label className="text-xs font-semibold tracking-wider text-text-secondary uppercase ml-1">
                    E-mail corporativo
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-accent-metal h-5 w-5" />
                    <input
                      type="email"
                      required
                      placeholder="exemplo@pharmacom.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full bg-surface border border-white/10 rounded-lg py-3.5 pl-12 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/60 placeholder:text-text-secondary/50"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold tracking-wider text-text-secondary uppercase ml-1">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-accent-metal h-5 w-5" />
                    <input
                      type="password"
                      required
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full bg-surface border border-white/10 rounded-lg py-3.5 pl-12 pr-11 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/60 placeholder:text-text-secondary/50"
                    />
                    <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary/60 hover:text-primary transition-colors">
                      <Eye className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center cursor-pointer group text-sm text-text-secondary">
                    <input type="checkbox" className="peer hidden" defaultChecked />
                    <span className="w-5 h-5 border border-white/20 rounded-sm bg-surface peer-checked:bg-primary peer-checked:border-primary transition-all flex items-center justify-center">
                      <Check className="h-3.5 w-3.5 text-background scale-0 peer-checked:scale-100 transition-transform" />
                    </span>
                    <span className="ml-3 group-hover:text-white transition-colors">Lembrar de mim</span>
                  </label>
                  <button type="button" className="text-xs uppercase tracking-wide text-primary hover:text-primary-dark">
                    Esqueci minha senha
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className={clsx(
                    'w-full bg-gradient-to-br from-primary to-primary-dark text-background font-semibold text-sm tracking-[0.2em]',
                    'py-4 rounded-lg flex items-center justify-center gap-2 uppercase shadow-card active:scale-[0.98] transition',
                    loading && 'opacity-80 cursor-wait'
                  )}
                >
                  Entrar no hub
                  <ArrowRight className="h-4 w-4" />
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

              <div className="mt-8 pt-6 border-t border-white/10 text-center">
                <p className="text-[9px] tracking-[0.3em] text-accent-metal uppercase flex items-center justify-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                  Biometric security enforced
                </p>
              </div>
            </div>

            <div className="mt-8 flex justify-center gap-8 text-[10px] tracking-[0.2em] uppercase text-accent-metal">
              <button className="flex items-center gap-2 hover:text-white transition-colors">
                <HelpCircle className="h-3.5 w-3.5" />
                Suporte técnico
              </button>
              <button className="flex items-center gap-2 hover:text-white transition-colors">
                <Shield className="h-3.5 w-3.5" />
                Estado do sistema
              </button>
            </div>
          </div>
        </main>

        <footer className="flex justify-between items-center w-full px-12 py-8 text-[10px] tracking-[0.2em] uppercase text-accent-metal/80">
          <div>© {new Date().getFullYear()} Pharmacom Labs. All rights reserved.</div>
          <div className="flex gap-8">
            <button className="hover:text-primary transition-colors">System status</button>
            <button className="hover:text-primary transition-colors">Privacy protocol</button>
          </div>
        </footer>
      </div>
    </div>
  );
};

export default LoginPage;
