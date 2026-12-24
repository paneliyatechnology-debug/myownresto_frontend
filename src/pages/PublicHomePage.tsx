import { SiteLogo } from '../components/SiteLogo';
import { navigateTo } from '../routes/appRouter';
import './landing.css';
import './bistro.css';
import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight, ArrowUp, Pause, Play,
  ChartBar as BarChart3,
  ChefHat,
  Clock,
  CreditCard,
  CookingPot, Coffee, Truck, Bread, PlayCircle,
  Gift,
  SquaresFour as LayoutGrid,
  List as Menu,
  Package,
  QrCode,
  Receipt,
  Storefront as Store,
  Users,
  ForkKnife as UtensilsCrossed,
  Wallet,
  X,
} from '@phosphor-icons/react';
import { usePublicPrices } from './usePublicPrices';

import { PlanChooser, Comparison } from './PlanChooser';
import { Questions, ServiceTour } from './ServiceTour';
type PreviewTab = 'floor' | 'pos' | 'kds' | 'qr';

const teams = [
  { title: 'Front of house', art: 'floor', apps: [
      { name: 'Billing POS', desc: 'Fast touch billing, splits & offline mode', icon: Receipt },
      { name: 'Floor & Tables', desc: 'Live layouts, merges & occupancy', icon: LayoutGrid },
      { name: 'QR & Online', desc: 'Table QR menus & live order tracking', icon: QrCode },
      { name: 'CRM & Loyalty', desc: 'Points, tiers, coupons & wallet', icon: Gift },
  ] },
  { title: 'Kitchen & stock', art: 'kds', apps: [
      { name: 'Kitchen Display', desc: 'Station routing & prep timers', icon: ChefHat },
      { name: 'Digital Menu', desc: 'Organize dishes, variants & modifiers', icon: UtensilsCrossed },
      { name: 'Inventory', desc: 'Recipes, stock alerts & wastage logs', icon: Package },
      { name: 'Expenses & Cash', desc: 'Cash drawer shifts & payouts', icon: CreditCard },
  ] },
  { title: 'Management', art: 'pos', apps: [
      { name: 'Staff & Shifts', desc: 'Role permissions & shift scheduling', icon: Users },
      { name: 'Multi-Outlet HQ', desc: 'Central menu, overrides & transfers', icon: Store },
      { name: 'Business Reports', desc: 'Item sales, margins & EOD audit', icon: BarChart3 },
      { name: 'GST & Accounts', desc: 'Double-entry ledger & GST exports', icon: Wallet },
  ] },
];

const EASE = [0.22, 1, 0.36, 1] as const;

const venues = [
  { name: 'Restaurants', icon: UtensilsCrossed }, { name: 'Cafés', icon: Coffee },
  { name: 'Bakeries', icon: Bread }, { name: 'Food trucks', icon: Truck },
  { name: 'Cloud kitchens', icon: CookingPot },
];
const previews = [
  { id: 'floor', note: 'Check seats and running bills.', label: 'Floor Plan', icon: LayoutGrid },
  { id: 'pos', note: 'Add items and split payments.', label: 'Billing POS', icon: Receipt },
  { id: 'kds', note: 'Follow each kitchen ticket.', label: 'Kitchen Display', icon: ChefHat },
  { id: 'qr', note: 'Order from a guest’s phone.', label: 'QR Menu', icon: QrCode },
] as const;
const steps = [
  { title: 'Plan the shift', tab: 'floor',
    body: 'Assign staff roles, check which tables are free and open a shared order for the team.' },
  { title: 'Run the kitchen', tab: 'kds',
    body: 'Route dishes to the right station. Chefs see new items, prep times and special requests on each ticket.' },
  { title: 'Close the books', tab: 'pos',
    body: 'Split a bill, collect payment and review GST, recipe stock and cash totals at the end of the shift.' },
] as const;

function FooterWordmark() {
  const reduceMotion = useReducedMotion();
  return (
    <motion.span
      aria-hidden="true"
      initial={reduceMotion ? false : 'above'}
      whileInView={reduceMotion ? undefined : 'landed'}
      viewport={{ amount: 0.35 }}
    >
      {Array.from('MyOwnResto', (letter, index) => (
        <motion.span
          key={index}
          variants={{
            above: { y: '-85%', opacity: 0, transition: { duration: 0 } },
            landed: {
              y: ['-85%', '5%', '-2%', '0%'],
              opacity: [0, 1, 1, 1],
              transition: { delay: index * 0.075, duration: 0.58, times: [0, 0.62, 0.82, 1], ease: 'easeOut' },
            },
          }}
        >
          {letter}
        </motion.span>
      ))}
    </motion.span>
  );
}

export function PublicHomePage({ plansOnly = false }: { plansOnly?: boolean }) {
  const {trial,plans, mode, loading, priceError, retry} = usePublicPrices();
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>(new URLSearchParams(window.location.search).get('cycle') === 'yearly' ? 'yearly' : 'monthly');
  const [paused, setPaused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<PreviewTab>(() => {
    const tab = new URLSearchParams(window.location.search).get('tour');
    return previews.find(p => p.id === tab)?.id ?? 'floor';
  });
  useEffect(() => {
    const target = window.location.hash.slice(1);
    if (target) document.getElementById(target)?.scrollIntoView({ behavior: 'instant' });
  }, []);

  const choose = (plan: string) => {
    if(plan==='free'){location.assign('/plans#pricing');return;}
    navigateTo('/signup?plan=' + plan + '&cycle=' + cycle);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="public-site bistro min-h-screen overflow-x-clip bg-white text-slate-900">
      
      <header className="sticky top-0 z-30 border-b border-slate-100 bg-white/95 backdrop-blur-md">
        <div className="site-wrap site-bar">
          <SiteLogo />

          <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 lg:flex">
            <a href={plansOnly ? "/#overview" : "#overview"} className="transition hover:text-slate-900">
              Overview
            </a>
            <a href={plansOnly ? "/#features" : "#features"} className="transition hover:text-slate-900">
              Features
            </a>
            <a href={plansOnly ? "/#modules" : "#modules"} className="transition hover:text-slate-900">
              All Apps
            </a>
            <a href={plansOnly ? "/#walkthrough" : "#walkthrough"} className="transition hover:text-slate-900">Try a table</a>
            <a href="#pricing" className="transition hover:text-slate-900">
              Pricing
            </a>
          </nav>

          <div className="site-actions flex items-center gap-4">
            <a
              href="/login"
              className="text-sm font-semibold text-slate-700 transition hover:text-[#19533f]"
            >
              Sign in
            </a>
            <button
              type="button"
              onClick={() => choose('free')}
            >
              View plans <ArrowRight size={16} weight="bold"/>
            </button>
          </div>

          <button
            type="button"
            className="ml-2 rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-expanded={menuOpen} aria-label="Toggle menu"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        <AnimatePresence>
          {menuOpen && (
            <motion.nav
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="flex flex-col gap-3 overflow-hidden border-t border-slate-100 bg-white px-5 py-4 text-sm font-medium lg:hidden"
            >
              <a href={plansOnly ? "/#overview" : "#overview"} onClick={() => setMenuOpen(false)} className="text-slate-700">
                Overview
              </a>
              <a href={plansOnly ? "/#features" : "#features"} onClick={() => setMenuOpen(false)} className="text-slate-700">
                Features
              </a>
              <a href={plansOnly ? "/#modules" : "#modules"} onClick={() => setMenuOpen(false)} className="text-slate-700">
                All Apps
              </a>
              <a href={plansOnly ? "/#walkthrough" : "#walkthrough"} onClick={() => setMenuOpen(false)}>Try a table</a>
              <a href="#pricing" onClick={() => setMenuOpen(false)} className="text-slate-700">
                Pricing
              </a>
              <button
                type="button"
                className="rounded-xl bg-[#19533f] px-4 py-2.5 text-center font-semibold text-white"
                onClick={() => {
                  setMenuOpen(false);
                  choose('free');
                }}
              >
                View plans
              </button>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      <main>
        {!plansOnly && <>
        <section id="overview" className="restaurant-hero">
          <div className="site-wrap hero-layout">
            <div>
              <div className="hero-label"><span /> All-in-one restaurant POS</div>
              <h1>Your restaurant,<br /><em>in perfect sync.</em></h1>
              <p>Take orders, send tickets to the kitchen and settle GST bills from one POS. Track stock and sales as you go.</p>
              <div className="hero-links">
                <button onClick={() => choose('free')}>Choose a plan <ArrowRight weight="bold" size={19}/></button>
                <a href={plansOnly ? "/#demo" : "#demo"}><PlayCircle size={22} /> Explore demo</a>
              </div>
            </div>
            <div className="shop-scene">
              <i aria-hidden="true">✦</i><i aria-hidden="true">✦</i>
              <img src="/bistro1280.webp" srcSet="/bistro680.webp 680w, /bistro1280.webp 1280w"
              sizes="(max-width: 800px) 92vw, (max-width: 1280px) 46vw, 600px"
              width="1280" height="853" alt="Restaurant owner taking an order while her team serves lunch" />
            </div>
          </div>
          <div className="venue-strip" data-paused={paused}>
            <div className="venue-track">
              {[0,1].map(copy => <ul key={copy} aria-hidden={copy === 1}>
                {venues.map(({ name, icon: Icon }) => <li key={name}><Icon size={27} />{name}</li>)}
              </ul>)}
            </div>
            <button type="button" aria-label={paused ? 'Resume scrolling' : 'Pause scrolling'} onClick={() => setPaused(!paused)}>
              {paused ? <Play weight="fill"/> : <Pause weight="fill"/>}
            </button>
          </div>
        </section>
        <section id="demo">
          <div className="site-wrap">
            <div className="section-label">Product tour</div>
            <h2>See MyOwnResto <em>in action.</em></h2>
            <div className="tour-stage">
            <div className="demo-switch" role="group" aria-label="Product previews">
              {previews.map(({ id, label, note, icon: Icon }) => (
                <button key={id} aria-pressed={previewTab === id} onClick={() => setPreviewTab(id)}>
                  {previewTab === id && <motion.span className="tab-highlight" layoutId="tour-tab" transition={{ type: 'spring', stiffness: 360, damping: 32 }} />}
                  <Icon size={20} weight={previewTab === id ? 'fill' : 'regular'}/><span>{label}<small>{note}</small></span>
                </button>
              ))}
            </div>
            <motion.div className="demo-frame" initial={{y:24}} whileInView={{y:0}} viewport={{once:true}}>
              <div className="screen-bar"><span aria-hidden="true">● ● ●</span><b aria-live="polite">{previews.find(t=>t.id===previewTab)?.label} · Preview</b><a href="#walkthrough">Try a table <ArrowRight/></a></div>
              <div className="overflow-hidden rounded-2xl bg-white">
                <div className="bg-[#F8F9FA] p-4 sm:p-6">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={previewTab}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.25, ease: EASE }}
                    >
                      {previewTab === 'floor' && (
                        <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
                          <div className="rounded-2xl border border-slate-200 bg-white p-4">
                            <div className="mb-3 flex items-center justify-between">
                              <div>
                                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                  Main Dining Room
                                </div>
                                <div className="text-sm font-bold text-slate-900">
                                  Live Table Status
                                </div>
                              </div>
                              <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
                                <span className="inline-flex items-center gap-1">
                                  <span
                                    className="h-2 w-2 rounded-full"
                                    style={{ backgroundColor: '#16A34A' }}
                                  />
                                  Free
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <span
                                    className="h-2 w-2 rounded-full"
                                    style={{ backgroundColor: '#19533f' }}
                                  />
                                  Seated
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <span
                                    className="h-2 w-2 rounded-full"
                                    style={{ backgroundColor: '#D97706' }}
                                  />
                                  Billed
                                </span>
                              </div>
                            </div>
                            <div className="preview-tables grid grid-cols-2 gap-3 sm:grid-cols-3">
                              {[
                                { code: 'T1', guests: '4 seats', status: 'Seated · 18m', amount: '₹1,420', accent: '#19533f', bg: '#edf5ec' },
                                { code: 'T2', guests: '2 seats', status: 'Available', amount: 'Ready', accent: '#16A34A', bg: '#DCFCE7' },
                                { code: 'T3', guests: '6 seats', status: 'Waiting Bill', amount: '₹3,280', accent: '#D97706', bg: '#FEF3C7' },
                                { code: 'T4', guests: '4 seats', status: 'Seated · 7m', amount: '₹860', accent: '#19533f', bg: '#edf5ec' },
                                { code: 'T5', guests: '2 seats', status: 'Available', amount: 'Ready', accent: '#16A34A', bg: '#DCFCE7' },
                                { code: 'P1', guests: 'Patio · 4', status: 'QR Order', amount: '₹1,150', accent: '#19533f', bg: '#edf5ec' },
                              ].map((tbl) => (
                                <motion.div
                                  key={tbl.code}
                                  whileHover={{ y: -2 }}
                                  className="rounded-xl border border-slate-200 bg-white p-3 transition hover:shadow-sm"
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="text-sm font-bold text-slate-900">{tbl.code}</span>
                                    <span
                                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                      style={{ backgroundColor: tbl.bg, color: tbl.accent }}
                                    >
                                      {tbl.status}
                                    </span>
                                  </div>
                                  <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                                    <span>{tbl.guests}</span>
                                    <span className="font-bold text-slate-900">{tbl.amount}</span>
                                  </div>
                                </motion.div>
                              ))}
                            </div>
                          </div>

                          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4">
                            <div>
                              <div className="text-[11px] font-bold uppercase tracking-wider text-[#19533f]">
                                Table T1 · Running Order
                              </div>
                              <div className="mt-1 text-base font-bold text-slate-900">
                                #ORD-1042 · 4 Guests
                              </div>
                              <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3 text-xs">
                                <div className="flex justify-between">
                                  <span className="text-slate-700">2× Paneer Tikka Pizza</span>
                                  <span className="font-semibold text-slate-900">₹680</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-700">2× Masala Chaas</span>
                                  <span className="font-semibold text-slate-900">₹120</span>
                                </div>
                                <div className="flex justify-between">
                                  <span className="text-slate-700">1× Dal Makhani + Naan</span>
                                  <span className="font-semibold text-slate-900">₹552</span>
                                </div>
                              </div>
                            </div>
                            <div className="mt-4 border-t border-slate-100 pt-3">
                              <div className="flex justify-between text-sm font-bold text-slate-900">
                                <span>Total (incl. GST)</span>
                                <span>₹1,420.00</span>
                              </div>
                              <div className="mt-3 grid grid-cols-2 gap-2">
                                <span className="rounded-lg border border-slate-200 py-2 text-center text-xs font-semibold text-slate-700">
                                  Split Bill
                                </span>
                                <span className="rounded-lg bg-[#19533f] py-2 text-center text-xs font-semibold text-white">
                                  Settle &amp; Print
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {previewTab === 'pos' && (
                        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
                          <div className="rounded-2xl border border-slate-200 bg-white p-4">
                            <div className="mb-3 flex items-center justify-between">
                              <span className="text-sm font-bold text-slate-900">Quick Menu Grid</span>
                              <span className="rounded-lg bg-[#edf5ec] px-2.5 py-1 text-[11px] font-semibold text-[#19533f]">
                                Dine-In · Takeaway · Delivery
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                              {[
                                { name: 'Margherita Pizza', price: '₹280', tag: 'Veg' },
                                { name: 'Farmhouse Pizza', price: '₹320', tag: 'Veg' },
                                { name: 'Butter Chicken', price: '₹360', tag: 'Non-Veg' },
                                { name: 'Cold Coffee', price: '₹90', tag: 'Bar' },
                                { name: 'Garlic Naan', price: '₹60', tag: 'Tandoor' },
                                { name: 'Gulab Jamun', price: '₹80', tag: 'Dessert' },
                              ].map((dish) => (
                                <div
                                  key={dish.name}
                                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                                >
                                  <div className="text-[10px] font-semibold text-slate-400">{dish.tag}</div>
                                  <div className="mt-1 text-xs font-bold text-slate-900">{dish.name}</div>
                                  <div className="mt-2 text-xs font-extrabold text-[#19533f]">
                                    {dish.price}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                          <div className="rounded-2xl border border-slate-200 bg-white p-4">
                            <div className="text-sm font-bold text-slate-900">Instant Settlement</div>
                            <p className="mt-1 text-xs text-slate-500">
                              Accept Cash, UPI QR, Cards or split tender in one tap.
                            </p>
                            <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
                              <div className="flex justify-between text-slate-600">
                                <span>Subtotal</span>
                                <span>₹840.00</span>
                              </div>
                              <div className="flex justify-between text-slate-600">
                                <span>GST (5%)</span>
                                <span>₹42.00</span>
                              </div>
                              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                                <span>Payable</span>
                                <span>₹882.00</span>
                              </div>
                            </div>
                            <div className="mt-3 flex gap-2">
                              <span className="flex-1 rounded-xl bg-[#111827] py-2.5 text-center text-xs font-bold text-white">
                                Send KOT
                              </span>
                              <span className="flex-1 rounded-xl bg-[#19533f] py-2.5 text-center text-xs font-bold text-white">
                                Collect UPI
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      {previewTab === 'kds' && (
                        <div className="grid gap-3 sm:grid-cols-3">
                          {[
                            { ticket: 'KOT #108', src: 'Table T4 · Dine-In', mins: '4m ago', items: ['2× Paneer Tikka', '1× Butter Naan', '1× Masala Chaas'], state: 'Preparing' },
                            { ticket: 'KOT #109', src: 'QR Menu · Patio P1', mins: '2m ago', items: ['1× Farmhouse Pizza', '2× Cold Coffee'], state: 'New Order' },
                            { ticket: 'KOT #110', src: 'Takeaway #24', mins: '9m ago', items: ['2× Veg Biryani', '2× Raita'], state: 'Ready to Serve' },
                          ].map((kot) => (
                            <div key={kot.ticket} className="rounded-2xl border border-slate-200 bg-white p-4">
                              <div className="flex items-center justify-between">
                                <span className="text-sm font-bold text-slate-900">{kot.ticket}</span>
                                <span className="rounded-full bg-[#edf5ec] px-2.5 py-0.5 text-[10px] font-bold text-[#19533f]">
                                  {kot.state}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                                <Clock className="h-3 w-3" /> {kot.src} · {kot.mins}
                              </div>
                              <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs font-medium text-slate-800">
                                {kot.items.map((it) => (
                                  <li key={it}>{it}</li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      )}

                      {previewTab === 'qr' && (
                        <div className="grid items-center gap-6 md:grid-cols-2">
                          <div className="rounded-2xl border border-slate-200 bg-white p-5">
                            <div className="flex items-center gap-3">
                              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#19533f] font-bold text-white">
                                M
                              </div>
                              <div>
                                <div className="text-sm font-bold text-slate-900">MyOwnResto Bistro</div>
                                <div className="text-xs text-slate-500">Table T3 · Contactless QR Menu</div>
                              </div>
                            </div>
                            <div className="mt-4 space-y-2.5">
                              {[
                                { name: 'Paneer Tikka Pizza', price: '₹340.00', veg: true },
                                { name: 'Masala Chaas', price: '₹60.00', veg: true },
                              ].map((d) => (
                                <div
                                  key={d.name}
                                  className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs"
                                >
                                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                                    <span
                                      className="inline-block h-2.5 w-2.5 rounded-full"
                                      style={{ backgroundColor: d.veg ? '#15803D' : '#B91C1C' }}
                                    />
                                    {d.name}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-bold text-slate-900">{d.price}</span>
                                    <span className="rounded-lg bg-[#edf5ec] px-2.5 py-1 font-bold text-[#19533f]">
                                      + Add
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                          <div className="space-y-3 px-2">
                            <div className="text-xs font-bold uppercase tracking-wider text-[#19533f]">
                              Table-Locked QR Ordering
                            </div>
                            <h3 className="demo-title">
                              Scan, customize &amp; order in seconds
                            </h3>
                            <p className="text-xs leading-relaxed text-slate-600">
                              Print unique QR codes per table. Guests browse live availability,
                              choose portions or add-ons, and track order progress in real time.
                            </p>
                          </div>
                        </div>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          </div>
          </div>
        </section>

        <ServiceTour />
        <section id="features" className="site-wrap service-steps">
          <div className="section-label">Features</div>
          <h2>From opening time <em>to closing time.</em></h2>
          <div className="step-grid">
            {steps.map(({ title, body, tab }, i) => (
              <motion.article key={title} initial={{ opacity:0, y:24 }} whileInView={{ opacity:1, y:0 }} viewport={{ once:true }} transition={{ duration:.45, delay:i*.1 }}>
                <img src={'/service-' + tab + '.webp'} width="540" height="360" loading="lazy" decoding="async" alt="" />
                <h3>{title}</h3>
                <p>{body}</p>
                <a href={plansOnly ? "/#demo" : "#demo"} onClick={() => setPreviewTab(tab)}>View {previews.find(p => p.id === tab)?.label} <ArrowRight /></a>
              </motion.article>
            ))}
          </div>
        </section>
        <section id="modules">
          <div className="site-wrap">
            <div className="section-label">All apps</div>
            <h2>One place for <em>every team.</em></h2>
            <div className="team-directory">
              {teams.map(({title, art, apps}, i) => (
                <motion.article key={art} initial={{y:18}} whileInView={{y:0}} viewport={{once:true}} transition={{delay:i*.08}}>
                  <header>
                    <h3>{title}</h3>
                    <img src={'/service-' + art + '.webp'} width="540" height="360" loading="lazy" alt="" />
                  </header>
                  <ul>{apps.map(({name,desc,icon:Icon}) =>
                    <li key={name}><Icon size={24} weight="duotone"/><div><h4>{name}</h4><p>{desc}</p></div></li>
                  )}</ul>
                </motion.article>
              ))}
            </div>
          </div>
        </section>

        </>}
        <section id="pricing">
          <div className="site-wrap">
            <div className="section-label">Billing plans</div>
            {plansOnly ? <h1>Plans for <em>every kitchen.</em></h1> : <h2>Pick a plan for <em>your place.</em></h2>}
            <p className="plan-intro">{trial?.enabled ? 'Start with a '+trial.days+'-day free trial. Pay to continue after the trial.' : 'Choose a plan and pay to activate your account.'}</p>
            {priceError && <p role="alert" className="test-note">
              {plans.length ? 'Last known prices. Confirm before payment.' : 'Cannot reach the pricing server.'} <button className="underline font-semibold" onClick={retry}>Retry pricing</button>
            </p>}
            <PlanChooser illustrated plans={plans} cycle={cycle} setCycle={setCycle} onChoose={choose} loading={loading}/>
            <p className="test-note">{mode==='test'?'Razorpay Test Mode · No charge. Paid plans activate as test licences.':mode==='live'?'Pay once or opt in to automatic renewal at checkout.':loading ? 'Loading prices…' : ''}</p>
            <a className="compare-link" href={plansOnly ? '#compare' : '/plans?cycle=' + cycle + '#compare'}>
              Compare all features <ArrowRight weight="bold"/>
            </a>
          </div>
        </section>
        {plansOnly && <Comparison plans={plans} />}
        <Questions />
          <section className="join-band">
            <div className="site-wrap join-inner"><div><div className="section-label">Get started</div>
            <h2>Ready for your <em>first order?</em></h2>
            <button onClick={() => choose('free')}>Choose a plan <ArrowRight weight="bold"/></button>
            <a href="/login">Sign in</a></div>
            <motion.img loading="lazy" src="/restaurant-counter-sm.webp" width="650" height="520" alt="" initial={{y:35}} whileInView={{y:0}} viewport={{once:true}} />
            </div>
          </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800 bg-[#12372f] text-slate-300">
        <div className="site-wrap py-12">
          <div className="flex flex-col items-start justify-between gap-6 border-b border-white/10 pb-10 sm:flex-row sm:items-center">
            <SiteLogo />
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-slate-200">
                <span className="h-2 w-2 rounded-full bg-[#34D399]" />
                Offline billing
              </span>
              <span className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-slate-200">
                INR · GST billing
              </span>
            </div>
          </div>

          <div className="mt-10 grid gap-10 md:grid-cols-2 lg:grid-cols-[1.45fr_1fr_1fr_1fr]">
            <div>
              <h3 className="font-display text-sm font-semibold tracking-tight text-white">
                Built for restaurant teams
              </h3>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-400">
                Run POS billing, table floor plans, kitchen displays, QR ordering, recipe
                inventory, and GST accounting from one connected workspace.
              </p>
            </div>

            <div>
              <h3 className="font-display text-xs font-bold uppercase tracking-[0.12em] text-white">
                Platform
              </h3>
              <ul className="mt-4 space-y-3 text-sm text-slate-400">
                <li>
                  <a href={plansOnly ? "/#overview" : "#overview"} className="transition hover:text-white">
                    Overview
                  </a>
                </li>
                <li>
                  <a href={plansOnly ? "/#features" : "#features"} className="transition hover:text-white">
                    Shift &amp; Service Planning
                  </a>
                </li>
                <li>
                  <a href={plansOnly ? '/?tour=kds#demo' : '#demo'} onClick={() => setPreviewTab('kds')} className="transition hover:text-white">
                    Kitchen Display (KDS)
                  </a>
                </li>
                <li>
                  <a href={plansOnly ? "/#modules" : "#modules"} className="transition hover:text-white">
                    All Modules
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="font-display text-xs font-bold uppercase tracking-[0.12em] text-white">
                Operations
              </h3>
              <ul className="mt-4 space-y-3 text-sm text-slate-400">
                <li>
                  <a href={plansOnly ? '/?tour=pos#demo' : '#demo'} onClick={() => setPreviewTab('pos')} className="transition hover:text-white">
                    Billing POS &amp; Splits
                  </a>
                </li>
                <li>
                  <a href={plansOnly ? '/?tour=qr#demo' : '#demo'} onClick={() => setPreviewTab('qr')} className="transition hover:text-white">
                    QR &amp; Online Ordering
                  </a>
                </li>
                <li>
                  <a href={plansOnly ? "/#modules" : "#modules"} className="transition hover:text-white">
                    Inventory &amp; Recipes
                  </a>
                </li>
                <li>
                  <a href={plansOnly ? "/#modules" : "#modules"} className="transition hover:text-white">
                    CRM Loyalty &amp; GST
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="font-display text-xs font-bold uppercase tracking-[0.12em] text-white">
                Get Started
              </h3>
              <ul className="mt-4 space-y-3 text-sm text-slate-400">
                <li>
                  <a href={'/plans?cycle=' + cycle} className="transition hover:text-white">
                    Pricing &amp; Plans
                  </a>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => choose('free')}
                    className="text-left transition hover:text-white"
                  >
                    Choose a plan
                  </button>
                </li>
                <li>
                  <a href="/login" className="transition hover:text-white">
                    Sign in to Dashboard
                  </a>
                </li>
                <li>
                  <a href={plansOnly ? "/#modules" : "#modules"} className="transition hover:text-white">
                    Multi-Outlet HQ
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="closing-mark">
            <FooterWordmark />
            <button onClick={()=>window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})} aria-label="Back to top"><ArrowUp weight="bold"/></button>
          </div>
          <div className="mt-6 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-7 text-xs text-slate-400 sm:flex-row">
            <div>
              © {new Date().getFullYear()} MyOwnResto · All-in-one restaurant management
            </div>
            <div className="flex items-center gap-6 text-sm font-medium">
              <a href="/login" className="text-slate-300 transition hover:text-white">
                Sign in
              </a>
              <button
                type="button"
                onClick={() => choose('free')}
                className="font-semibold text-[#ffc08d] transition hover:text-white"
              >
                View plans →
              </button>
            </div>
          </div>
        </div>
      </footer>
    </div>
    </MotionConfig>
  );
}
