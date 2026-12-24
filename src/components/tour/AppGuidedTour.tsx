import { useBusiness } from '../../modules/multiOutlet/services/businessView';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowSquareOut,
  CheckCircle,
  Compass,
  ListChecks,
  X,
} from '@phosphor-icons/react';
import type { SessionUser } from '../../api/client';
import { navigateTo } from '../../routes/appRouter';
import { SparkleOrbitLottie, SuccessCheckLottie } from '../animations/LottieAnimations';
import { getTourStepsForUser, type TourStep } from './tourSteps';

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

type Placement = 'right' | 'left' | 'bottom' | 'top' | 'center';

interface PopoverCoords {
  top: number;
  left: number;
  placement: Placement;
  arrowOffset: number;
}

interface AppGuidedTourProps {
  open: boolean;
  user: SessionUser;
  onClose: (markDone: boolean) => void;
}

const POPOVER_W = 368;
const GAP = 14;
const VIEWPORT_PAD = 14;

function computePopoverCoords(
  rect: SpotlightRect | null,
  cardH: number,
  vw: number,
  vh: number,
): PopoverCoords {
  const w = Math.min(POPOVER_W, vw - VIEWPORT_PAD * 2);
  if (!rect || vw < 640) {
    return {
      top: Math.max(VIEWPORT_PAD, Math.min(vh - cardH - VIEWPORT_PAD, Math.round((vh - cardH) / 2))),
      left: Math.max(VIEWPORT_PAD, Math.round((vw - w) / 2)),
      placement: 'center',
      arrowOffset: 0,
    };
  }

  const targetCx = rect.left + rect.width / 2;
  const targetCy = rect.top + rect.height / 2;

  // 1. Top header items -> anchor directly below
  if (rect.top < 84 && rect.height < 80) {
    const left = Math.max(VIEWPORT_PAD, Math.min(vw - w - VIEWPORT_PAD, targetCx - w / 2));
    const top = Math.min(vh - cardH - VIEWPORT_PAD, rect.top + rect.height + GAP);
    return {
      top,
      left,
      placement: 'bottom',
      arrowOffset: Math.max(20, Math.min(w - 20, targetCx - left)),
    };
  }

  // 2. Left sidebar items -> anchor directly to the right
  if (rect.left < 260 && rect.width < 270 && vw - (rect.left + rect.width) > w + GAP + VIEWPORT_PAD) {
    const left = rect.left + rect.width + GAP;
    const top = Math.max(VIEWPORT_PAD, Math.min(vh - cardH - VIEWPORT_PAD, targetCy - Math.min(90, cardH / 3)));
    return {
      top,
      left,
      placement: 'right',
      arrowOffset: Math.max(22, Math.min(cardH - 22, targetCy - top)),
    };
  }

  // 3. Right-side panels (e.g., POS ticket register) -> anchor to the left
  if (rect.left > vw * 0.48 && rect.left > w + GAP + VIEWPORT_PAD) {
    const left = rect.left - w - GAP;
    const top = Math.max(VIEWPORT_PAD, Math.min(vh - cardH - VIEWPORT_PAD, rect.top + 24));
    return {
      top,
      left,
      placement: 'left',
      arrowOffset: Math.max(24, Math.min(cardH - 24, targetCy - top)),
    };
  }

  // 4. Wide workspace panels -> prefer below, otherwise above, otherwise inside/bottom-right
  const spaceBelow = vh - (rect.top + rect.height);
  const spaceAbove = rect.top;
  if (spaceBelow >= cardH + GAP + VIEWPORT_PAD) {
    const left = Math.max(VIEWPORT_PAD, Math.min(vw - w - VIEWPORT_PAD, targetCx - w / 2));
    return {
      top: rect.top + rect.height + GAP,
      left,
      placement: 'bottom',
      arrowOffset: Math.max(24, Math.min(w - 24, targetCx - left)),
    };
  }
  if (spaceAbove >= cardH + GAP + VIEWPORT_PAD) {
    const left = Math.max(VIEWPORT_PAD, Math.min(vw - w - VIEWPORT_PAD, targetCx - w / 2));
    return {
      top: rect.top - cardH - GAP,
      left,
      placement: 'top',
      arrowOffset: Math.max(24, Math.min(w - 24, targetCx - left)),
    };
  }

  // Fallback for tall panels occupying full height -> float cleanly near right or bottom-right of panel
  return {
    top: Math.max(VIEWPORT_PAD, Math.min(vh - cardH - VIEWPORT_PAD, rect.top + 18)),
    left: Math.max(VIEWPORT_PAD, Math.min(vw - w - VIEWPORT_PAD, rect.left + rect.width - w - 18)),
    placement: 'center',
    arrowOffset: 0,
  };
}

export function AppGuidedTour({ open, user, onClose }: AppGuidedTourProps) {
  const biz = useBusiness();
  const steps = useMemo(() => {
    const tips: Record<string, string[]> = {
      welcome: [`Welcome to your ${biz.name.toLowerCase()} workspace.`, 'Use the sidebar to find the pages available to your role.'],
      'outlet-switcher': ['Switch the active outlet.', 'Check the outlet before entering sales or updating stock.'],
      home: ['Review sales and open orders.', 'Choose a period to compare sales and order volume.'],
      pos: [`Start a ${biz.first === 'delivery' ? 'delivery' : biz.pickupLabel.toLowerCase()} bill.`, 'Search by name or scan a barcode to add items.'],
      'pos-order-setup': ['Choose an order type.', 'Use delivery to add an address and delivery charge.'],
      'pos-menu-grid': ['Find items by category or barcode.', 'Use Custom item for a one-off sale.'],
      'pos-ticket-register': ['Check quantities and discounts.', biz.kitchen ? 'Send new items to the kitchen with F8.' : 'Hold a sale to serve another customer.', 'Use F9 to settle and print.'],
      orders: ['Review sales and payments.', 'Filter by order number, payment status or channel.'],
      online_orders: ['Take orders online.', 'Create an outlet QR code to share the catalog.'],
      menu: ['Manage items, prices and availability.', 'Assign categories, barcodes and GST rates.'],
      inventory: ['Track stock and purchases.', biz.retail ? 'Link a product to stock to deduct units on sale.' : 'Link ingredients to recipes for stock deduction.'],
      growth: ['Manage subscriptions and offers.', 'Review plans and ordering channels.'],
      staff: ['Manage your team.', 'Assign permissions and individual PINs.'],
    };
    return getTourStepsForUser(user).filter(step =>
      (biz.tables || step.routeId !== 'tables') && (biz.kitchen || step.routeId !== 'kds')
    ).map(step => {
      const tip = !biz.tables && tips[step.id];
      return { ...step, section: biz.section(step.section),
        title: step.routeId && step.id === step.routeId ? biz.label(step.routeId, step.title) : step.title,
        ...(tip ? { summary: tip[0], howItWorks: tip.slice(1) } : {}) };
    });
  }, [user, biz]);
  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null);
  const [autoNavigate, setAutoNavigate] = useState(true);
  const [cardHeight, setCardHeight] = useState(340);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const cardRef = useRef<HTMLDivElement>(null);

  const currentStep: TourStep | undefined = steps[stepIndex] ?? steps[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= steps.length - 1;

  const goToStep = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(steps.length - 1, nextIdx));
      setDirection(clamped >= stepIndex ? 1 : -1);
      setStepIndex(clamped);
    },
    [stepIndex, steps.length],
  );

  useEffect(() => {
    if (open) {
      setDirection(1);
      setStepIndex(0);
    }
  }, [open, user.id]);

  // Navigate automatically to the step's page so controls & sidebar are live
  useEffect(() => {
    if (!open || !autoNavigate || !currentStep?.routePath) return;
    navigateTo(currentStep.routePath);
  }, [open, autoNavigate, currentStep?.routePath]);

  const measureTarget = useCallback(() => {
    if (typeof window !== 'undefined') {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    }
    if (!open || !currentStep?.targetSelector) {
      setSpotlight(null);
      return;
    }
    const el = document.querySelector(currentStep.targetSelector) as HTMLElement | null;
    if (!el) {
      setSpotlight(null);
      return;
    }
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      setSpotlight(null);
      return;
    }
    setSpotlight({
      top: rect.top - 4,
      left: rect.left - 4,
      width: rect.width + 8,
      height: rect.height + 8,
    });
  }, [open, currentStep?.targetSelector]);

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(measureTarget);
    const t1 = window.setTimeout(measureTarget, 120);
    const t2 = window.setTimeout(measureTarget, 340);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [open, stepIndex, measureTarget]);

  useLayoutEffect(() => {
    if (!open || !cardRef.current) return;
    const h = cardRef.current.getBoundingClientRect().height;
    if (h > 0 && Math.abs(h - cardHeight) > 4) {
      setCardHeight(h);
    }
  }, [open, stepIndex, currentStep?.id, cardHeight]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose(true);
      } else if (e.key === 'ArrowRight') {
        if (!isLast) goToStep(stepIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        if (!isFirst) goToStep(stepIndex - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isFirst, isLast, stepIndex, goToStep, onClose]);

  if (!open || !currentStep) return null;

  const StepIcon = currentStep.icon;
  const progressPct = Math.round(((stepIndex + 1) / steps.length) * 100);
  const coords = computePopoverCoords(spotlight, cardHeight, viewport.w, viewport.h);
  const cardWidth = Math.min(POPOVER_W, viewport.w - VIEWPORT_PAD * 2);

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-[70]"
        role="dialog"
        aria-modal="true"
        aria-label="MyOwnRestro Feature Tour"
      >
        {/* Click-catcher: dim only when there's no spotlight cutout; when spotlight exists, its box-shadow dims everything outside the cutout cleanly without darkening the target itself */}
        <div
          className={`fixed inset-0 transition-colors duration-200 ${
            spotlight ? 'bg-transparent' : 'bg-[#0F172A]/50 backdrop-blur-[1px]'
          }`}
          onClick={() => onClose(true)}
        />

        {/* Cutout Spotlight Ring (Target stays 100% bright and sharp!) */}
        {spotlight && (
          <motion.div
            initial={false}
            animate={{
              top: spotlight.top,
              left: spotlight.left,
              width: spotlight.width,
              height: spotlight.height,
            }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="pointer-events-none fixed z-[71] rounded-xl border-2 border-[#3B82F6] shadow-[0_0_0_9999px_rgba(15,23,42,0.52)] ring-4 ring-[#1D63ED]/25"
          >
            <motion.span
              aria-hidden="true"
              animate={{ opacity: [0.35, 0.85, 0.35], scale: [1, 1.02, 1] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute inset-0 rounded-xl border border-[#60A5FA]"
            />
          </motion.div>
        )}

        {/* Anchored Popover Card right next to target */}
        <motion.div
          ref={cardRef}
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{
            opacity: 1,
            scale: 1,
            top: coords.top,
            left: coords.left,
          }}
          transition={{ type: 'spring', stiffness: 300, damping: 30 }}
          style={{ width: cardWidth }}
          className="tour-card fixed z-[72] rounded-2xl border border-[#DCE8FF] bg-white shadow-2xl"
        >
          {/* Directional Arrow pointing directly at target */}
          {coords.placement === 'bottom' && (
            <div
              style={{ left: coords.arrowOffset - 7 }}
              className="absolute -top-2 h-3.5 w-3.5 rotate-45 border-l border-t border-[#DCE8FF] bg-white"
            />
          )}
          {coords.placement === 'top' && (
            <div
              style={{ left: coords.arrowOffset - 7 }}
              className="absolute -bottom-2 h-3.5 w-3.5 rotate-45 border-b border-r border-[#DCE8FF] bg-white"
            />
          )}
          {coords.placement === 'right' && (
            <div
              style={{ top: coords.arrowOffset - 7 }}
              className="absolute -left-2 h-3.5 w-3.5 rotate-45 border-b border-l border-[#DCE8FF] bg-white"
            />
          )}
          {coords.placement === 'left' && (
            <div
              style={{ top: coords.arrowOffset - 7 }}
              className="absolute -right-2 h-3.5 w-3.5 rotate-45 border-r border-t border-[#DCE8FF] bg-white"
            />
          )}

          {/* Top Animated Progress Bar */}
          <div className="h-1.5 w-full overflow-hidden rounded-t-2xl bg-[#EEF4FF]">
            <motion.div
              className="h-full bg-gradient-to-r from-[#1D63ED] via-[#3B82F6] to-[#1D63ED]"
              initial={false}
              animate={{ width: `${progressPct}%` }}
              transition={{ type: 'spring', stiffness: 240, damping: 28 }}
            />
          </div>

          <div className="p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <motion.span
                  key={currentStep.section}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                  className="inline-flex items-center gap-1 rounded-full bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-bold text-[#1D63ED]"
                >
                  <Compass size={13} weight="bold" />
                  {currentStep.section}
                </motion.span>
                <span className="num text-[11px] font-semibold text-[#6B7280]">
                  {stepIndex + 1} / {steps.length}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onClose(true)}
                aria-label="Close feature tour"
                className="rounded-lg p-1 text-[#6B7280] transition hover:bg-[#F3F4F6] hover:text-[#111827]"
              >
                <X size={16} weight="bold" />
              </button>
            </div>

            {/* Animated Step Content */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={currentStep.id}
                initial={{ opacity: 0, x: direction * 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: direction * -16 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                {/* Icon + Title + Summary */}
                <div className="mt-3 flex items-start gap-3">
                  {stepIndex === 0 ? (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EEF4FF]">
                      <SparkleOrbitLottie className="h-11 w-11" />
                    </div>
                  ) : isLast ? (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EEF4FF]">
                      <SuccessCheckLottie className="h-11 w-11" />
                    </div>
                  ) : (
                    <motion.div
                      initial={{ scale: 0.86, rotate: -6 }}
                      animate={{ scale: 1, rotate: 0 }}
                      transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1D63ED] text-white shadow-xs"
                    >
                      <StepIcon size={20} weight="duotone" />
                    </motion.div>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-bold leading-snug tracking-tight text-[#111827]">
                      {currentStep.title}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
                      {currentStep.summary}
                    </p>
                  </div>
                </div>

                {/* Compact Staggered How It Works */}
                <div className="mt-3 rounded-xl border border-[#ECEEF2] bg-[#F9FAFB] p-3">
                  <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#111827]">
                    <ListChecks size={13} weight="bold" className="text-[#1D63ED]" />
                    How it works
                  </div>
                  <ol className="space-y-1.5">
                    {currentStep.howItWorks.map((line, i) => (
                      <motion.li
                        key={i}
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.04 + i * 0.045, duration: 0.2 }}
                        className="flex items-start gap-2 text-[11px] leading-snug text-[#374151]"
                      >
                        <span className="num mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EEF4FF] text-[10px] font-bold text-[#1D63ED]">
                          {i + 1}
                        </span>
                        <span>{line}</span>
                      </motion.li>
                    ))}
                  </ol>
                </div>
              </motion.div>
            </AnimatePresence>

            {/* Animated Interactive Step Pills + Follow Toggle */}
            <div className="mt-3 flex items-center justify-between gap-2">
              <div className="flex flex-1 flex-wrap items-center gap-1" role="tablist" aria-label="Tour steps">
                {steps.map((s, idx) => {
                  const isActive = idx === stepIndex;
                  const isVisited = idx < stepIndex;
                  return (
                    <motion.button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`Step ${idx + 1}: ${s.title}`}
                      title={`${idx + 1}. ${s.title}`}
                      onClick={() => goToStep(idx)}
                      layout
                      animate={{
                        width: isActive ? 18 : 6,
                        backgroundColor: isActive ? '#1D63ED' : isVisited ? '#93C5FD' : '#E5E7EB',
                      }}
                      whileHover={{ scale: 1.25 }}
                      whileTap={{ scale: 0.9 }}
                      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                      className="h-1.5 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D63ED]"
                    />
                  );
                })}
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={autoNavigate}
                onClick={() => setAutoNavigate((v) => !v)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-1 text-[10px] font-semibold text-[#4B5563] transition hover:border-[#C7D9FD] hover:text-[#111827]"
              >
                <span
                  className={`relative inline-flex h-3.5 w-6 items-center rounded-full transition-colors ${
                    autoNavigate ? 'bg-[#1D63ED]' : 'bg-[#D1D5DB]'
                  }`}
                >
                  <motion.span
                    layout
                    transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                    className={`inline-block h-2.5 w-2.5 rounded-full bg-white shadow-xs ${
                      autoNavigate ? 'translate-x-3' : 'translate-x-0.5'
                    }`}
                  />
                </span>
                Follow
              </button>
            </div>

            {/* Footer Controls */}
            <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[#F3F4F6] pt-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onClose(true)}
                  className="rounded-lg px-2 py-1.5 text-xs font-semibold text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                >
                  Skip
                </button>
                {currentStep.routePath && !autoNavigate && (
                  <button
                    type="button"
                    onClick={() => navigateTo(currentStep.routePath!)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-2 py-1.5 text-[11px] font-semibold text-[#1D63ED]"
                  >
                    <ArrowSquareOut size={12} weight="bold" />
                    Open
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <motion.button
                  type="button"
                  disabled={isFirst}
                  whileTap={isFirst ? undefined : { scale: 0.96 }}
                  onClick={() => goToStep(stepIndex - 1)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB] disabled:opacity-40"
                >
                  <ArrowLeft size={13} weight="bold" />
                  Back
                </motion.button>

                {isLast ? (
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.96 }}
                    onClick={() => onClose(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D63ED] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-[#1550C8]"
                  >
                    <CheckCircle size={14} weight="fill" />
                    Finish
                  </motion.button>
                ) : (
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.96 }}
                    onClick={() => goToStep(stepIndex + 1)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D63ED] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-[#1550C8]"
                  >
                    Next
                    <ArrowRight size={13} weight="bold" />
                  </motion.button>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
