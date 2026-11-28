import { useEffect, useRef } from 'react';

const openModals = [];
let previousOverflow;
const focusable = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const visibleControls = element => [...element.querySelectorAll(focusable)].filter(control => control.getClientRects().length && !control.closest('[inert]'));

export function useModalFocus(ref, visible, onClose) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!visible || !ref.current) return undefined;
    const modal = ref.current;
    const trigger = document.activeElement;
    if (!openModals.length) { previousOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    openModals.push(modal);
    openModals.forEach(element => { element.inert = element !== modal; });
    const frame = requestAnimationFrame(() => {
      const input = visibleControls(modal).find(control => control.matches('input,select,textarea'));
      (input || visibleControls(modal)[0] || modal).focus({ preventScroll: true });
    });
    const handleKey = event => {
      if (openModals.at(-1) !== modal) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeRef.current(); }
      if (event.key === 'Tab') {
        const controls = visibleControls(modal);
        const first = controls[0], last = controls.at(-1);
        if (!first) { event.preventDefault(); modal.focus(); }
        else if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', handleKey, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', handleKey, true);
      const index = openModals.indexOf(modal);
      if (index !== -1) openModals.splice(index, 1);
      modal.inert = false;
      openModals.forEach(element => { element.inert = element !== openModals.at(-1); });
      if (!openModals.length) document.body.style.overflow = previousOverflow;
      if (trigger?.isConnected && !trigger.closest('[inert]')) trigger.focus({ preventScroll: true });
    };
  }, [ref, visible]);
}
