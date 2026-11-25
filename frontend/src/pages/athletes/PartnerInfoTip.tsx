import { Info } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';

/**
 * "i" com explicação ao passar o mouse (ou tocar). É um span, não um botão, para poder ficar
 * dentro de cartões e linhas clicáveis; o clique nele não abre a linha.
 */
const PartnerInfoTip = ({ text }: { text: string }) => (
  <Tooltip content={text}>
    <span
      role="img"
      tabIndex={0}
      aria-label={text}
      onClick={(event) => event.stopPropagation()}
      className="inline-flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full text-text-muted transition-colors hover:text-text-secondary focus-visible:text-text-primary focus-visible:outline-none"
    >
      <Info className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  </Tooltip>
);

export default PartnerInfoTip;
