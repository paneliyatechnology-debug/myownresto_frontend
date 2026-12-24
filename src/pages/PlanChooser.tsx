import {StoreArt} from './BistroArt';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChefHat, Buildings, Sparkle } from '@phosphor-icons/react';
import './plans.css';

export type PlanPrice = { planCode:string; features:string[]; name:string; summary:string; tier:'pro'|'enterprise'; prices: Record<string, number | null> };
export type Cycle = 'monthly' | 'yearly';
const displayPlans=(plans:PlanPrice[])=>plans.map(p=>({...p,id:p.planCode,Icon:p.tier==='pro'?ChefHat:Buildings,level:p.tier==='pro'?1:2}));

export const featureLabels:Record<string,string>={home:'Dashboard',pos:'Billing POS',orders:'Orders & EOD',kds:'Kitchen Display',online_orders:'Online & QR',menu:'Menu & Items',tables:'Tables & Floor',inventory:'Inventory & Shifts',loyalty:'CRM & Loyalty',accounting:'Accounting & GST',reports:'Business Reports',expenses:'Expenses & Cash',multi_outlet:'Multi-Outlet HQ',aggregators:'Swiggy & aggregators',adstudio:'Coupons & Ad Studio',bookings:'Waitlist & bookings',ai:'AI assistant',settings:'Outlet settings',staff:'Staff management',roles:'Roles & permissions',kiosk:'Kiosk configuration',cloud_backup:'Extended cloud sync'};
const money = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function PlanChooser({ plans, cycle, setCycle, onChoose, current, busy, loading, renewOnly, testMode, illustrated }: {
  renewOnly?:boolean; testMode?:boolean; illustrated?: boolean; plans: PlanPrice[]; cycle: Cycle; setCycle: (value: Cycle) => void;
  onChoose: (code: string) => void; current?: string; busy?: boolean; loading?: boolean;
}) {
  const tiers=displayPlans(plans);
  const root = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!root.current || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setShown(true); observer.disconnect(); }
    });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={root} className={'plan-picker' + (shown ? ' plans-visible' : '')}>
    <div className="plan-cycle" role="group" aria-label="Billing cycle" data-cycle={cycle}>
      {(['monthly', 'yearly'] as const).map(c =>
        <button key={c} disabled={busy} aria-pressed={c === cycle} onClick={() => setCycle(c)}>{c}</button>)}
    </div>
    <div className="plan-grid">
      {tiers.map(({ id, name, Icon, summary,level,prices,features }) => {

        const amount = prices?.[cycle];
        const saving = prices?.monthly && prices.yearly ? 12 * prices.monthly - prices.yearly : 0;
        const active = id === current;
        return <article key={id} className={'tier tier-' + id}>
          {illustrated && <StoreArt level={level}/>}
          <div className="tier-top">
            <svg className="plan-rays" aria-hidden="true" viewBox="0 0 100 55">
              <path d="M14 52Q49 27 86 52 M7 44L18 38 M21 20L31 31 M48 10V27 M76 20L67 31 M92 44L81 38" />
            </svg>
            <span><Icon size={29} weight="duotone" /></span>
            {active ? <b>Current plan</b> : id === 'pro' && <b><Sparkle weight="fill" size={15}/> Featured</b>}
          </div>
          <h3>{name}</h3>
          <p>{summary}</p>
          <div className="rate" aria-live="polite">
            <div key={cycle + amount}>
              <strong>{id === 'free' ? '₹0' : amount ? money(amount) : loading ? '…' : 'Paid plan'}</strong>
              {(amount || id === 'free') && <span> / {cycle === 'monthly' ? 'month' : 'year'}</span>}
              {!amount && id !== 'free' && !loading && <small>{cycle === 'monthly' ? 'Monthly' : 'Yearly'} price unavailable</small>}
              {id === 'free' && <small>No card required</small>}
            </div>
            {saving > 0 && <small>{cycle === 'yearly' ? 'You save ' : 'Save '}{money(saving)} with yearly billing</small>}
          </div>
          <ul>
            {features.map(k=>featureLabels[k]||k).map(text => <li key={text}><Check weight="bold"/>{text}</li>)}
          </ul>
          <button disabled={busy || renewOnly || active || (id !== 'free' && !amount)} onClick={() => onChoose(id)}>
            {active ? 'Current plan' : current ? id === 'free' ? 'Switch to Free' : (testMode?'Test ':'Pay for ') + name + ' checkout'
              : id === 'free' ? 'Create free account' : 'Choose ' + name}
            {!active && <ArrowRight weight="bold" />}
          </button>
        </article>;
      })}
    </div>
  </div>;
}

export function Comparison({plans}:{plans:PlanPrice[]}) {
  const tiers=displayPlans(plans);
  return <section id="compare" className="compare site-wrap">
    <div className="section-label">Plan comparison</div>
    <h2>What’s <em>included?</em></h2>
    <div className="overflow-x-auto"><table>
      <thead><tr><th>Features</th>{tiers.map(t => <th key={t.id}>{t.name}</th>)}</tr></thead>
      <tbody>{Object.entries(featureLabels).filter(([key])=>tiers.some(t=>t.features.includes(key))).map(([key,text]) =>
        <tr key={text}><th scope="row">{text}</th>{tiers.map((t) =>
          <td key={t.id}>{t.features.includes(key) ? <Check aria-label="Included" weight="bold" size={18}/> : <span aria-label="Not included">—</span>}</td>)}</tr>)}</tbody>
    </table></div>
  </section>;
}
