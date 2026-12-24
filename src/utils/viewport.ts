// On iOS the keyboard can resize and pan the visual viewport without changing 100dvh.
export function observeViewport() {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  const root = document.documentElement;
  let frame = 0;
  function update() {
    if (!viewport) return;
    const active = document.activeElement;
    const editing = active?.matches('input,textarea,[contenteditable=true]');
    const keyboard = editing && viewport.scale === 1 && window.innerHeight - viewport.height > 90;
    root.toggleAttribute('data-keyboard', !!keyboard);
    if (keyboard) {
      root.style.setProperty('--visible-height', viewport.height + 'px');
      root.style.setProperty('--visible-top', viewport.offsetTop + 'px');
    } else {
      root.style.removeProperty('--visible-height');
      root.style.removeProperty('--visible-top');
    }
  }
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  };
  viewport.addEventListener('resize', schedule);
  viewport.addEventListener('scroll', schedule);
  document.addEventListener('focusin', schedule);
  document.addEventListener('focusout', schedule);
  return () => {
    cancelAnimationFrame(frame);
    viewport.removeEventListener('resize', schedule);
    viewport.removeEventListener('scroll', schedule);
    document.removeEventListener('focusin', schedule);
    document.removeEventListener('focusout', schedule);
    root.removeAttribute('data-keyboard');
    root.style.removeProperty('--visible-height');
    root.style.removeProperty('--visible-top');
  };
}
