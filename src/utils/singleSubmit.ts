import type { FormEvent } from 'react';

// Key by DOM form so the lock survives React renders and unrelated forms stay usable.
const pending = new WeakSet<HTMLFormElement>();

export function singleSubmit(handler: (event: FormEvent<HTMLFormElement>) => Promise<void>) {
  return async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (pending.has(form)) return;
    pending.add(form);
    form.setAttribute('aria-busy', 'true');
    try {
      await handler(event);
    } finally {
      pending.delete(form);
      form.removeAttribute('aria-busy');
    }
  };
}
