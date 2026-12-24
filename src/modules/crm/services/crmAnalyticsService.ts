import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { OrderType } from '../../../types/pos';
import { ensureCrmDefaults } from '../repositories/crmRepository';
import type {
  CrmCampaign,
  CrmCustomer,
  CrmReferral,
  CustomerAnalytics,
  CustomerFeedback,
  CustomerSegment,
} from '../types/crm';
import { getLoyaltyBalance, recordLoyaltyEntry } from './loyaltyService';
import { getWalletBalance, recordWalletTransaction } from './walletService';

export async function computeCustomerAnalytics(
  customerId: string,
  db: PosLocalDatabase = localDb,
): Promise<CustomerAnalytics> {
  const allOrders = await db.orders.toArray();
  // Exclude cancelled/void orders and treat only settled/billed/open non-cancelled orders linked to customer
  const customerOrders = allOrders.filter(
    (o) => o.customerId === customerId && o.orderStatus !== 'void',
  );

  const completedOrders = customerOrders.filter((o) => o.orderStatus === 'settled');
  const lifetimeValuePaise = completedOrders.reduce((s, o) => s + o.totalPaise, 0);
  const totalOrders = completedOrders.length;
  const averageOrderValuePaise = totalOrders > 0 ? Math.round(lifetimeValuePaise / totalOrders) : 0;

  const sortedDates = completedOrders
    .map((o) => o.createdAt)
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
  const lastVisitDate = sortedDates[0] ?? null;
  const daysSinceLastVisit = lastVisitDate
    ? Math.floor((Date.now() - new Date(lastVisitDate).getTime()) / 86400000)
    : null;

  const typeCounts = new Map<OrderType, number>();
  for (const o of completedOrders) {
    const t = o.orderType as OrderType;
    typeCounts.set(t, (typeCounts.get(t) ?? 0) + 1);
  }
  let preferredOrderType: OrderType | null = null;
  let maxCount = 0;
  for (const [t, c] of typeCounts.entries()) {
    if (c > maxCount) {
      maxCount = c;
      preferredOrderType = t;
    }
  }

  const orderIds = new Set(completedOrders.map((o) => o.id));
  const items = (await db.orderItems.toArray()).filter((i) => orderIds.has(i.orderId));
  const itemCounts = new Map<string, number>();
  for (const it of items) {
    itemCounts.set(it.itemNameSnapshot, (itemCounts.get(it.itemNameSnapshot) ?? 0) + it.quantity);
  }
  const favoriteProducts = Array.from(itemCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const [loyaltyBalance, wallet] = await Promise.all([
    getLoyaltyBalance(customerId, db),
    getWalletBalance(customerId, db),
  ]);

  return {
    customerId,
    totalOrders,
    lifetimeValuePaise,
    averageOrderValuePaise,
    lastVisitDate,
    daysSinceLastVisit,
    preferredOrderType,
    favoriteProducts,
    loyaltyBalance,
    walletBalancePaise: wallet.totalPaise,
    promoWalletBalancePaise: wallet.promoPaise,
  };
}

export async function refreshSegments(
  db: PosLocalDatabase = localDb,
): Promise<CustomerSegment[]> {
  await ensureCrmDefaults(db);
  const [customers, segments] = await Promise.all([
    db.crmCustomers.where('status').equals('active').toArray(),
    db.crmSegments.toArray(),
  ]);

  const analyticsMap = new Map<string, CustomerAnalytics>();
  for (const c of customers) {
    analyticsMap.set(c.id, await computeCustomerAnalytics(c.id, db));
  }

  const currentMonth = new Date().getMonth() + 1;
  const nowIso = new Date().toISOString();

  for (const seg of segments) {
    const memberIds: string[] = [];
    for (const c of customers) {
      const a = analyticsMap.get(c.id)!;
      if (seg.ruleType === 'new' && a.totalOrders <= 1) memberIds.push(c.id);
      else if (seg.ruleType === 'frequent' && a.totalOrders >= (seg.minVisits ?? 5)) memberIds.push(c.id);
      else if (seg.ruleType === 'vip' && a.lifetimeValuePaise >= (seg.minSpendPaise ?? 1500000)) memberIds.push(c.id);
      else if (
        seg.ruleType === 'inactive' &&
        a.daysSinceLastVisit !== null &&
        a.daysSinceLastVisit >= (seg.inactiveDays ?? 30)
      ) {
        memberIds.push(c.id);
      } else if (seg.ruleType === 'birthday_month' && c.dateOfBirth) {
        const m = Number(c.dateOfBirth.split('-')[1]);
        if (m === currentMonth) memberIds.push(c.id);
      } else if (seg.ruleType === 'loyalty_member' && a.loyaltyBalance > 0) {
        memberIds.push(c.id);
      }
    }
    seg.memberIds = memberIds;
    seg.refreshedAt = nowIso;
    await db.crmSegments.put(seg);
  }

  return segments;
}

export async function createReferral(
  referrerId: string,
  referredId: string,
  rewardPoints = 100,
  rewardWalletPaise = 5000,
  db: PosLocalDatabase = localDb,
): Promise<CrmReferral> {
  if (referrerId === referredId) {
    throw new Error('Self-referral is not allowed');
  }
  const referrer = await db.crmCustomers.get(referrerId);
  if (!referrer) throw new Error('Referrer customer not found');

  const idempotencyKey = `ref-${referrerId}-${referredId}`;
  const existing = await db.crmReferrals.where('idempotencyKey').equals(idempotencyKey).first();
  if (existing) return existing;

  const referral: CrmReferral = {
    id: crypto.randomUUID(),
    idempotencyKey,
    referrerCustomerId: referrerId,
    referredCustomerId: referredId,
    referralCode: referrer.referralCode,
    status: 'registered',
    rewardPoints,
    rewardWalletPaise,
    createdAt: new Date().toISOString(),
  };
  await db.crmReferrals.put(referral);
  return referral;
}

export async function qualifyAndRewardReferral(
  referredCustomerId: string,
  qualifyingOrderId: string,
  db: PosLocalDatabase = localDb,
): Promise<CrmReferral | null> {
  const ref = await db.crmReferrals
    .where('referredCustomerId')
    .equals(referredCustomerId)
    .first();
  if (!ref || ref.status === 'rewarded' || ref.status === 'cancelled') {
    return ref ?? null;
  }

  if (ref.rewardPoints > 0) {
    await recordLoyaltyEntry(
      {
        idempotencyKey: `ref-pts-${ref.id}`,
        customerId: ref.referrerCustomerId,
        orderId: qualifyingOrderId,
        type: 'referral_bonus',
        points: ref.rewardPoints,
        reason: `Referral bonus for inviting customer`,
      },
      db,
    );
  }
  if (ref.rewardWalletPaise > 0) {
    await recordWalletTransaction(
      {
        idempotencyKey: `ref-wal-${ref.id}`,
        customerId: ref.referrerCustomerId,
        orderId: qualifyingOrderId,
        type: 'promo_credit',
        amountPaise: ref.rewardWalletPaise,
        isPromotional: true,
        reason: `Referral wallet credit`,
      },
      db,
    );
  }

  ref.status = 'rewarded';
  ref.qualifyingOrderId = qualifyingOrderId;
  ref.rewardedAt = new Date().toISOString();
  await db.crmReferrals.put(ref);
  return ref;
}

export async function getConsentFilteredAudience(
  campaign: Pick<CrmCampaign, 'channel' | 'segmentId'>,
  db: PosLocalDatabase = localDb,
): Promise<CrmCustomer[]> {
  const [customers, consents, segments] = await Promise.all([
    db.crmCustomers.where('status').equals('active').toArray(),
    db.crmConsent.toArray(),
    db.crmSegments.toArray(),
  ]);
  const consentMap = new Map(consents.map((c) => [c.customerId, c]));
  const seg = campaign.segmentId ? segments.find((s) => s.id === campaign.segmentId) : undefined;
  const segSet = seg ? new Set(seg.memberIds) : null;

  return customers.filter((c) => {
    if (segSet && !segSet.has(c.id)) return false;
    const con = consentMap.get(c.id);
    if (!con) return false;
    if (campaign.channel === 'whatsapp') return con.whatsappOptIn;
    if (campaign.channel === 'sms') return con.smsOptIn;
    return con.emailOptIn;
  });
}

export async function getCrmDashboardMetrics(db: PosLocalDatabase = localDb) {
  await ensureCrmDefaults(db);
  const [customers, loyaltyEntries, walletEntries, feedback, orders] = await Promise.all([
    db.crmCustomers.where('status').equals('active').toArray(),
    db.crmLoyaltyLedger.toArray(),
    db.crmWalletLedger.toArray(),
    db.crmFeedback.toArray(),
    db.orders.toArray(),
  ]);

  const settled = orders.filter((o) => o.orderStatus === 'settled');
  const totalRevenuePaise = settled.reduce((s, o) => s + o.totalPaise, 0);
  const pointsIssued = loyaltyEntries.filter((e) => e.points > 0).reduce((s, e) => s + e.points, 0);
  const pointsRedeemed = loyaltyEntries
    .filter((e) => e.type === 'redeem')
    .reduce((s, e) => s + Math.abs(e.points), 0);
  const walletOutstandingPaise = Math.max(
    0,
    walletEntries.reduce((s, e) => s + e.amountPaise, 0),
  );
  const avgFeedback =
    feedback.length > 0
      ? Number((feedback.reduce((s, f) => s + f.rating, 0) / feedback.length).toFixed(2))
      : 0;

  return {
    totalCustomers: customers.length,
    totalSettledOrders: settled.length,
    totalRevenuePaise,
    pointsIssued,
    pointsRedeemed,
    walletOutstandingPaise,
    feedbackCount: feedback.length,
    avgFeedback,
  };
}

export async function recordCustomerFeedback(
  input: Omit<CustomerFeedback, 'id' | 'createdAt' | 'status'>,
  db: PosLocalDatabase = localDb,
): Promise<CustomerFeedback> {
  const fb: CustomerFeedback = {
    ...input,
    id: crypto.randomUUID(),
    status: 'new',
    createdAt: new Date().toISOString(),
  };
  await db.crmFeedback.put(fb);
  return fb;
}
