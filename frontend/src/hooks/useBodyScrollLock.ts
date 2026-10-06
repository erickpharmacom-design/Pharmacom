import { useEffect } from 'react';

let activeLocks = 0;
let previousBodyOverflow = '';

const lockBodyScroll = () => {
  if (typeof document === 'undefined') return;

  if (activeLocks === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }

  activeLocks += 1;
};

const unlockBodyScroll = () => {
  if (typeof document === 'undefined') return;
  if (activeLocks === 0) return;

  activeLocks -= 1;
  if (activeLocks === 0) {
    document.body.style.overflow = previousBodyOverflow;
  }
};

const useBodyScrollLock = (locked: boolean) => {
  useEffect(() => {
    if (!locked) return;

    lockBodyScroll();
    return () => {
      unlockBodyScroll();
    };
  }, [locked]);
};

export default useBodyScrollLock;
