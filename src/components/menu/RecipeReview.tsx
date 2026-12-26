import { useEffect, useRef, useState } from 'react';
import { apiAction, apiFetch } from '../../api/client';
import type { MenuItem } from '../../types/pos';

interface Suggestion {
  source: string | null;
  stock: {id: string; name: string; unit: string}[];
  suggestedIngredients: {ingredientId: string; quantity: number | null}[];
}

export function RecipeReview({dish, close}: {dish: MenuItem; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Suggestion>();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const controller = new AbortController();
    apiFetch<Suggestion>('/api/v1/recipes/ai-suggest', {
      method: 'POST', body: JSON.stringify({itemId: dish.id}), signal: controller.signal,
    }).then(result => {
      if (controller.signal.aborted) return;
      setData(result);
      setAmounts(Object.fromEntries(result.suggestedIngredients.map(i => [i.ingredientId, String(i.quantity ?? '')])));
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => { controller.abort(); el.close(); };
  }, [dish.id]);

  async function save() {
    if (busy) return;
    setBusy(true);
    const items = Object.entries(amounts).map(([ingredientId, value]) => ({ingredientId, quantity: Number(value)}));
    try {
      await apiAction('/api/v1/recipes', {method: 'POST', body: JSON.stringify({itemId: dish.id, items})});
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save recipe');
      setBusy(false);
    }
  }

  return <dialog ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) close(); }}
    className="m-auto w-[min(94vw,490px)] rounded-2xl bg-white text-slate-900 shadow-xl backdrop:bg-black/40">
    <form className="flex max-h-[85dvh] flex-col" onSubmit={e => {e.preventDefault(); void save();}}>
      <header className="border-b p-4">
        <h2 className="break-words text-lg font-semibold">Recipe · {dish.name}</h2>
        <p className="text-sm text-slate-600">Menu item saved. Review stock usage for one serving.</p>
      </header>
      <fieldset disabled={busy} className="space-y-3 overflow-y-auto p-4 text-sm">
        {!data && !error && <p>Checking similar dishes…</p>}
        {data && <p>{data.source ? 'Suggested from ' + data.source : data.stock.length ? 'Choose ingredients and enter quantities.' : 'Add stock in Ingredients, then open Recipes.'}</p>}
        {data?.stock.filter(i => i.id in amounts).map(i =>
          <div key={i.id} className="flex items-center gap-2">
            <label className="min-w-0 flex-1 break-words" htmlFor={i.id}>{i.name} ({i.unit})</label>
            <input className="w-24 rounded-lg border p-2" id={i.id} type="number" required min="0.000001" step="any"
              value={amounts[i.id]} onChange={e => setAmounts({...amounts, [i.id]: e.target.value})}/>
            <button type="button" className="p-2 text-red-700" aria-label={'Remove ' + i.name}
              onClick={() => {const next = {...amounts}; delete next[i.id]; setAmounts(next);}}>×</button>
          </div>)}
        {data && data.stock.length > Object.keys(amounts).length &&
          <select aria-label="Add ingredient" className="w-full rounded-lg border p-2" value=""
            onChange={e => setAmounts({...amounts, [e.target.value]: ''})}>
            <option value="" disabled>+ Add ingredient</option>
            {data.stock.filter(i => !(i.id in amounts)).map(i => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
          </select>}
      </fieldset>
      {error && <p role="alert" className="px-4 text-red-700">{error}</p>}
      <footer className="flex justify-end gap-3 border-t p-4">
        <button type="button" disabled={busy} onClick={close}>Later</button>
        <button className="rounded-lg bg-emerald-900 px-4 py-2 text-white disabled:opacity-50" disabled={busy || !Object.keys(amounts).length}>Save recipe</button>
      </footer>
    </form>
  </dialog>;
}
