import { ArrowsClockwise as RefreshCw } from '@phosphor-icons/react';
import React, { useEffect, useState } from 'react';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { localDb } from '../../../services/offline/localDatabase';
import {
  getConsentFilteredAudience,
  recordCustomerFeedback,
  refreshSegments,
} from '../services/crmAnalyticsService';
import type { CrmCampaign, CrmCoupon, CrmReferral, CustomerFeedback, CustomerSegment } from '../types/crm';

export function CouponsCampaignsFeedbackTab() {
  const [coupons, setCoupons] = useState<CrmCoupon[]>([]);
  const [segments, setSegments] = useState<CustomerSegment[]>([]);
  const [campaigns, setCampaigns] = useState<CrmCampaign[]>([]);
  const [referrals, setReferrals] = useState<CrmReferral[]>([]);
  const [feedbacks, setFeedbacks] = useState<CustomerFeedback[]>([]);

  const [couponForm, setCouponForm] = useState({ code: 'FESTIVE15', discountType: 'percent' as const, discountValue: 15, minOrderRupees: 300 });
  const [campForm, setCampForm] = useState({ name: 'Weekend Offer', channel: 'whatsapp' as const, messageTemplate: 'Flat 15% off this weekend!' });
  const [fbForm, setFbForm] = useState({ rating: 5 as 1 | 2 | 3 | 4 | 5, category: 'food' as const, comments: '' });
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const [cp, sg, cm, rf, fb] = await Promise.all([
      localDb.crmCoupons.toArray(),
      localDb.crmSegments.toArray(),
      localDb.crmCampaigns.toArray(),
      localDb.crmReferrals.toArray(),
      localDb.crmFeedback.orderBy('createdAt').reverse().toArray(),
    ]);
    setCoupons(cp);
    setSegments(sg);
    setCampaigns(cm);
    setReferrals(rf);
    setFeedbacks(fb);
  };

  useEffect(() => {
    void load();
  }, []);

  const addCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date();
    const nextYear = new Date(now.getTime() + 365 * 86400000);
    await localDb.crmCoupons.put({
      id: crypto.randomUUID(),
      code: couponForm.code.trim().toUpperCase(),
      name: couponForm.code.trim().toUpperCase(),
      discountType: couponForm.discountType,
      discountValue: couponForm.discountValue,
      minOrderPaise: couponForm.minOrderRupees * 100,
      startDate: now.toISOString(),
      endDate: nextYear.toISOString(),
      usageLimit: 500,
      perCustomerLimit: 5,
      usedCount: 0,
      eligibleOrderTypes: [],
      eligibleOutletIds: [],
      eligibleCategoryIds: [],
      eligibleItemIds: [],
      eligibleTierIds: [],
      stackableWithLoyalty: true,
      isActive: true,
      createdAt: now.toISOString(),
    });
    setMsg(`Coupon ${couponForm.code.toUpperCase()} created`);
    await load();
  };

  const addCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const audience = await getConsentFilteredAudience({ channel: campForm.channel });
    await localDb.crmCampaigns.put({
      id: crypto.randomUUID(),
      name: campForm.name,
      type: 'weekend',
      channel: campForm.channel,
      messageTemplate: campForm.messageTemplate,
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 30 * 86400000).toISOString(),
      status: 'active',
      sentCount: audience.length,
      createdAt: new Date().toISOString(),
    });
    setMsg(`Campaign queued (consent-opted audience: ${audience.length} customers; backend gateway required for live send)`);
    await load();
  };

  const addFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    await recordCustomerFeedback({
      outletId: 'default-outlet',
      rating: fbForm.rating,
      category: fbForm.category,
      comments: fbForm.comments,
    });
    setFbForm({ ...fbForm, comments: '' });
    await load();
  };

  return (
    <div className="space-y-4">
      {msg && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">{msg}</div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-slate-900">Coupons ({coupons.length})</h3>
          <form onSubmit={addCoupon} className="grid grid-cols-3 gap-2 text-xs">
            <input
              value={couponForm.code}
              onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })}
              placeholder="Code"
              required
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 uppercase"
            />
            <input
              type="number"
              value={couponForm.discountValue}
              onChange={(e) => setCouponForm({ ...couponForm, discountValue: Number(e.target.value) })}
              placeholder="% Off"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5"
            />
            <button type="submit" className="rounded-lg bg-slate-900 font-bold text-white">Create Coupon</button>
          </form>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {coupons.map((c) => (
              <span key={c.id} className="rounded-full bg-amber-50 px-2.5 py-1 font-bold text-amber-800 ring-1 ring-amber-200">
                {c.code} · {c.discountValue}% (Used: {c.usedCount}/{c.usageLimit})
              </span>
            ))}
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Customer Segments ({segments.length})</h3>
            <button
              onClick={async () => {
                await refreshSegments();
                await load();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold"
            >
              <RefreshCw className="h-3 w-3" /> Refresh
            </button>
          </div>
          <div className="space-y-1.5 text-xs">
            {segments.map((s) => (
              <div key={s.id} className="flex justify-between rounded bg-slate-50 px-2.5 py-1.5">
                <span className="font-semibold text-slate-800">{s.name}</span>
                <span className="font-bold text-orange-600">{s.memberIds.length} members</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-slate-900">Campaigns ({campaigns.length}) · Referrals ({referrals.length})</h3>
          <form onSubmit={addCampaign} className="flex gap-2 text-xs">
            <input
              value={campForm.name}
              onChange={(e) => setCampForm({ ...campForm, name: e.target.value })}
              className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5"
            />
            <button type="submit" className="rounded-lg bg-orange-600 px-3 py-1.5 font-bold text-white">
              Preview &amp; Queue
            </button>
          </form>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-slate-900">Customer Feedback ({feedbacks.length})</h3>
          <form onSubmit={addFeedback} className="flex gap-2 text-xs">
            <SelectDropdown
              size="sm"
              ariaLabel="Rating"
              className="w-24 shrink-0"
              value={String(fbForm.rating)}
              onChange={(val) => setFbForm({ ...fbForm, rating: Number(val) as 1 | 2 | 3 | 4 | 5 })}
              options={[5, 4, 3, 2, 1].map((r) => ({ value: String(r), label: `${r} ★` }))}
            />
            <input
              value={fbForm.comments}
              onChange={(e) => setFbForm({ ...fbForm, comments: e.target.value })}
              placeholder="Guest feedback..."
              required
              className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5"
            />
            <button type="submit" className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white">Save</button>
          </form>
        </div>
      </div>
    </div>
  );
}
