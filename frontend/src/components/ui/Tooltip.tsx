import { ReactElement, ReactNode } from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';

interface TooltipProps {
  content: ReactNode;
  children: ReactElement;
  side?: 'top' | 'right' | 'bottom' | 'left';
}

const Tooltip = ({ content, children, side = 'top' }: TooltipProps) => (
  <TooltipPrimitive.Provider delayDuration={300} skipDelayDuration={150}>
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={7}
          collisionPadding={10}
          className="z-[1200] max-w-72 rounded-lg border border-white/[0.1] bg-[#07111d] px-2.5 py-1.5 text-[11px] font-medium leading-4 text-[#dce8f7] shadow-xl shadow-black/60"
        >
          {content}
          <TooltipPrimitive.Arrow className="fill-[#07111d]" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  </TooltipPrimitive.Provider>
);

export default Tooltip;
