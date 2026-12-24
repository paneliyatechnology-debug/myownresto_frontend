import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type {
  CommunicationConsent,
  CrmCustomer,
  CustomerSegment,
  LoyaltyProgram,
  LoyaltyTier,
} from '../types/crm';

export const DEFAULT_LOYALTY_PROGRAM: Omit<LoyaltyProgram, 'updatedAt'> = {
  id: 'prog-default',
  name: 'MyOwnResto Rewards',
  pointsPerRupees: 10,
  currencyUnitPaise: 10000, // 10 points per ₹100
  minEligiblePurchasePaise: 10000, // ₹100 minimum
  maxPointsPerOrder: 5000,
  pointValuePaise: 100, // 1 point = ₹1
  minRedeemPoints: 20,
  maxRedeemPercentOfBill: 50,
  eligibleOrderTypes: ['dine_in', 'takeout', 'delivery'],
  eligibleOutletIds: [],
  expiryDays: 365,
  isActive: true,
};

export const DEFAULT_LOYALTY_TIERS: LoyaltyTier[] = [
  {
    id: 'tier-bronze',
    name: 'Bronze',
    rank: 1,
    minSpendPaise: 0,
    minVisits: 0,
    minPoints: 0,
    pointsMultiplier: 1,
    discountPercent: 0,
    benefits: 'Standard 1x points earning',
    allowAutoDowngrade: false,
    isActive: true,
  },
  {
    id: 'tier-silver',
    name: 'Silver',
    rank: 2,
    minSpendPaise: 500000, // ₹5,000
    minVisits: 5,
    minPoints: 500,
    pointsMultiplier: 1.25,
    discountPercent: 5,
    benefits: '1.25x points + 5% member discount',
    allowAutoDowngrade: false,
    isActive: true,
  },
  {
    id: 'tier-gold',
    name: 'Gold',
    rank: 3,
    minSpendPaise: 1500000, // ₹15,000
    minVisits: 15,
    minPoints: 1500,
    pointsMultiplier: 1.5,
    discountPercent: 10,
    benefits: '1.5x points + 10% member discount + priority table',
    allowAutoDowngrade: false,
    isActive: true,
  },
  {
    id: 'tier-platinum',
    name: 'Platinum',
    rank: 4,
    minSpendPaise: 3000000, // ₹30,000
    minVisits: 30,
    minPoints: 3000,
    pointsMultiplier: 2,
    discountPercent: 15,
    benefits: '2x points + 15% discount + complimentary dessert',
    allowAutoDowngrade: false,
    isActive: true,
  },
];

export const DEFAULT_SEGMENTS: Omit<CustomerSegment, 'memberIds' | 'refreshedAt'>[] = [
  { id: 'seg-new', name: 'New Customers', description: '0-1 completed orders', ruleType: 'new' },
  { id: 'seg-freq', name: 'Frequent Diners', description: '5+ completed visits', ruleType: 'frequent', minVisits: 5 },
  { id: 'seg-vip', name: 'VIP High Spenders', description: 'Lifetime spend >= ₹15,000', ruleType: 'vip', minSpendPaise: 1500000 },
  { id: 'seg-inactive', name: 'Inactive (30+ days)', description: 'No visit in 30 days', ruleType: 'inactive', inactiveDays: 30 },
  { id: 'seg-bday', name: 'Birthday This Month', description: 'Birthdays in current month', ruleType: 'birthday_month' },
];

export async function ensureCrmDefaults(db: PosLocalDatabase = localDb): Promise<void> {
  await db.isReady();
  const now = new Date().toISOString();
  if ((await db.crmLoyaltyPrograms.count()) === 0) {
    await db.crmLoyaltyPrograms.put({ ...DEFAULT_LOYALTY_PROGRAM, updatedAt: now });
  }
  if ((await db.crmLoyaltyTiers.count()) === 0) {
    await db.crmLoyaltyTiers.bulkPut(DEFAULT_LOYALTY_TIERS);
  }
  if ((await db.crmSegments.count()) === 0) {
    await db.crmSegments.bulkPut(
      DEFAULT_SEGMENTS.map((s) => ({ ...s, memberIds: [], refreshedAt: now })),
    );
  }
}

export async function createOrUpdateCustomer(
  input: {
    id?: string;
    name: string;
    phone: string;
    email?: string;
    dateOfBirth?: string;
    anniversary?: string;
    gender?: string;
    address?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    notes?: string;
    tags?: string[];
    preferredOutletId?: string;
    preferredOrderType?: CrmCustomer['preferredOrderType'];
    referredByCode?: string;
    consent?: { whatsappOptIn?: boolean; smsOptIn?: boolean; emailOptIn?: boolean };
  },
  db: PosLocalDatabase = localDb,
): Promise<CrmCustomer> {
  await ensureCrmDefaults(db);
  const phone = input.phone.trim();
  const now = new Date().toISOString();

  const existing = input.id
    ? await db.crmCustomers.get(input.id)
    : await db.crmCustomers.where('phone').equals(phone).first();

  let referredByCustomerId = existing?.referredByCustomerId;
  if (!existing && input.referredByCode) {
    const referrer = await db.crmCustomers
      .where('referralCode')
      .equals(input.referredByCode.trim().toUpperCase())
      .first();
    if (referrer) {
      referredByCustomerId = referrer.id;
    }
  }

  const customer: CrmCustomer = {
    id: existing?.id ?? crypto.randomUUID(),
    customerCode: existing?.customerCode ?? `CUST-${Date.now().toString().slice(-5)}`,
    name: input.name.trim(),
    phone,
    email: input.email?.trim() || existing?.email,
    dateOfBirth: input.dateOfBirth || existing?.dateOfBirth,
    anniversary: input.anniversary || existing?.anniversary,
    gender: input.gender || existing?.gender,
    address: input.address || existing?.address,
    city: input.city || existing?.city,
    state: input.state || existing?.state,
    postalCode: input.postalCode || existing?.postalCode,
    notes: input.notes ?? existing?.notes,
    tags: input.tags ?? existing?.tags ?? [],
    preferredOutletId: input.preferredOutletId || existing?.preferredOutletId,
    preferredOrderType: input.preferredOrderType || existing?.preferredOrderType,
    tierId: existing?.tierId ?? 'tier-bronze',
    referralCode:
      existing?.referralCode ??
      `REF-${input.name.trim().slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'R')}${Math.floor(1000 + Math.random() * 9000)}`,
    referredByCustomerId,
    status: existing?.status ?? 'active',
    registrationDate: existing?.registrationDate ?? now,
    updatedAt: now,
    syncStatus: 'pending',
  };

  await db.crmCustomers.put(customer);

  const existingConsent = await db.crmConsent.where('customerId').equals(customer.id).first();
  const consent: CommunicationConsent = {
    id: existingConsent?.id ?? crypto.randomUUID(),
    customerId: customer.id,
    whatsappOptIn: input.consent?.whatsappOptIn ?? existingConsent?.whatsappOptIn ?? false,
    smsOptIn: input.consent?.smsOptIn ?? existingConsent?.smsOptIn ?? false,
    emailOptIn: input.consent?.emailOptIn ?? existingConsent?.emailOptIn ?? false,
    updatedAt: now,
  };
  await db.crmConsent.put(consent);

  // Enqueue in existing Phase 3 offline sync queue
  await db.syncQueue.put({
    id: crypto.randomUUID(),
    operationId: `crm-customer-${customer.id}-${now}`,
    entityType: 'customer',
    entityId: customer.id,
    action: existing ? 'update' : 'create',
    payload: customer as unknown as Record<string, unknown>,
    idempotencyKey: `cust-${customer.id}-${now}`,
    status: 'pending',
    attempts: 0,
    lastAttemptAt: null,
    nextAttemptAt: now,
    createdAt: now,
    updatedAt: now,
    error: null,
  });

  return customer;
}

export async function searchCustomers(
  query: string,
  db: PosLocalDatabase = localDb,
): Promise<CrmCustomer[]> {
  await ensureCrmDefaults(db);
  const all = await db.crmCustomers.where('status').equals('active').toArray();
  const q = query.trim().toLowerCase();
  if (!q) return all;
  return all.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.customerCode.toLowerCase().includes(q) ||
      (c.email ?? '').toLowerCase().includes(q),
  );
}
