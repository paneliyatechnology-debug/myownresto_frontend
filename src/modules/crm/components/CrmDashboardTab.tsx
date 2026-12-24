import { Medal as Award, Cake, TrendUp as TrendingUp, Users, Wallet } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { formatRupees } from '../../../api/client';
import { localDb } from '../../../services/offline/localDatabase';
import { getCrmDashboardMetrics } from '../services/crmAnalyticsService';
import type { CrmCustomer } from '../types/crm';

export function CrmDashboardTab() {
  const [metrics, setMetrics] = useState({
    totalCustomers: 0,
    totalSettledOrders: 0,
    totalRevenuePaise: 0,
    pointsIssued: 0,
    pointsRedeemed: 0,
    walletOutstandingPaise: 0,
    feedbackCount: 0,
    avgFeedback: 0,
  });
  const [birthdays, setBirthdays] = useState<CrmCustomer[]>([]);

  useEffect(() => {
    void getCrmDashboardMetrics().then(setMetrics);
    void localDb.crmCustomers
      .where('status')
      .equals('active')
      .toArray()
      .then((list) => {
        const m = new Date().getMonth() + 1;
        setBirthdays(
          list.filter((c) => c.dateOfBirth && Number(c.dateOfBirth.split('-')[1]) === m),
        );
      });
  }, []);

  const kpis = [
    { label: 'Total Customers', value: String(metrics.totalCustomers), icon: Users },
    { label: 'Settled Revenue', value: formatRupees(metrics.totalRevenuePaise), icon: TrendingUp },
    { label: 'Points Issued / Redeemed', value: `${metrics.pointsIssued} / ${metrics.pointsRedeemed}`, icon: Award },
    { label: 'Wallet Outstanding', value: formatRupees(metrics.walletOutstandingPaise), icon: Wallet },
  ];

  return (
    <div className="space-y-4">
      <div className="metric-strip">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                {k.label}
                <Icon className="h-4 w-4 text-orange-600" />
              </div>
              <div className="num mt-2 text-xl font-extrabold text-slate-900">{k.value}</div>
            </div>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Cake className="h-4 w-4 text-orange-600" /> Birthday Month Customers ({birthdays.length})
          </h3>
          {birthdays.length === 0 ? (
            <p className="mt-2 text-xs text-slate-400">No birthdays recorded this month.</p>
          ) : (
            <div className="mt-2 divide-y divide-slate-100">
              {birthdays.map((b) => (
                <div key={b.id} className="flex justify-between py-2 text-xs">
                  <span className="font-bold text-slate-800">{b.name}</span>
                  <span className="text-slate-500">{b.phone} · {b.dateOfBirth}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-bold text-slate-900">Feedback Overview</h3>
          <div className="mt-2 text-xs text-slate-600">
            Average Rating: <strong className="num text-slate-900">{metrics.avgFeedback} / 5</strong> ({metrics.feedbackCount} reviews)
          </div>
        </div>
      </div>
    </div>
  );
}
