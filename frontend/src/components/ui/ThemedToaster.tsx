import { Toaster } from 'sonner';
import { useTheme } from '@/lib/theme';

// Sempre montado: além dos avisos, mantém o tema aplicado em telas sem botão de tema,
// como o login.
const ThemedToaster = () => {
  const { theme } = useTheme();

  return (
    <Toaster
      position="bottom-right"
      theme={theme}
      richColors
      closeButton
      duration={5000}
      visibleToasts={4}
      offset={{ right: 24, bottom: 24 }}
      // No celular, acima da barra de abas (3.5rem + área segura do iPhone).
      mobileOffset={{ right: 16, left: 16, bottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }}
      toastOptions={{ closeButtonAriaLabel: 'Fechar aviso' }}
      className="pharmacom-toaster"
    />
  );
};

export default ThemedToaster;
