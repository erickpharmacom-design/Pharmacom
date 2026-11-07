import { FormEvent, useState } from 'react';
import clsx from 'clsx';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Eye, EyeOff, KeyRound, LoaderCircle } from 'lucide-react';
import { changePassword } from '@/services/access.service';
import { accessKeys } from '@/hooks/useAccess';

const MIN_LENGTH = 8;

const fieldCls =
  'h-11 w-full rounded-lg bg-white/[0.045] px-3.5 pr-11 text-[15px] text-text-primary placeholder:text-text-muted transition-colors hover:bg-white/[0.07] focus:bg-white/[0.07] focus:outline-none focus:ring-1 focus:ring-primary/60';

/** Primeiro acesso com senha provisória: troca obrigatória antes de usar o HUB. */
const ChangePasswordScreen = ({ onLogout }: { onLogout: () => void }) => {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (next.length < MIN_LENGTH) return setError(`A nova senha precisa ter pelo menos ${MIN_LENGTH} caracteres.`);
    if (next !== confirm) return setError('A confirmação não bate com a nova senha.');
    if (next === current) return setError('A nova senha precisa ser diferente da provisória.');
    setError(null);
    setLoading(true);
    try {
      await changePassword(current, next);
      await queryClient.invalidateQueries({ queryKey: ['access'] });
      toast.success('Senha trocada. Bem-vindo ao HUB!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao trocar a senha.');
    } finally {
      setLoading(false);
    }
  };

  const field = (value: string, onChange: (value: string) => void, placeholder: string, autoComplete: string, autoFocus = false) => (
    <label className="block">
      <span className="sr-only">{placeholder}</span>
      <span className="relative block">
        <input
          type={show ? 'text' : 'password'}
          required
          autoFocus={autoFocus}
          autoComplete={autoComplete}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={fieldCls}
        />
      </span>
    </label>
  );

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-6 py-12 text-text-primary">
      <form className="w-full max-w-[360px]" onSubmit={(event) => void submit(event)}>
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/15 text-primary">
          <KeyRound className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-center text-[22px] font-semibold">Crie sua senha</h1>
        <p className="mt-1.5 text-center text-[14px] text-text-secondary">
          Você entrou com uma senha provisória. Para continuar, defina uma senha só sua.
        </p>

        <div className="mt-8 space-y-3">
          {field(current, setCurrent, 'Senha provisória', 'current-password', true)}
          {field(next, setNext, `Nova senha (mínimo ${MIN_LENGTH} caracteres)`, 'new-password')}
          {field(confirm, setConfirm, 'Confirme a nova senha', 'new-password')}
        </div>
        <button
          type="button"
          onClick={() => setShow((value) => !value)}
          className="mt-2 inline-flex items-center gap-1.5 text-[13px] text-text-secondary hover:text-text-primary"
        >
          {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {show ? 'Ocultar senhas' : 'Mostrar senhas'}
        </button>

        {error && (
          <p className="mt-4 text-sm text-danger" role="alert">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className={clsx(
            'mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary text-[15px] font-medium text-on-primary transition-colors hover:bg-primary-hover',
            loading && 'cursor-wait'
          )}
        >
          {loading && <LoaderCircle className="h-4 w-4 animate-spin" />}
          Salvar senha e entrar
        </button>
        <button type="button" onClick={onLogout} className="mt-3 w-full text-center text-[13px] text-text-secondary hover:text-text-primary">
          Sair
        </button>
      </form>
    </div>
  );
};

export default ChangePasswordScreen;
