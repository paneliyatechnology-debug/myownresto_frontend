import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { OrderType } from '../../../types/pos';
import { ensureCrmDefaults } from '../repositories/crmRepository';
import type {
  LoyaltyLedgerEntry,
  LoyaltyProgram,
  LoyaltyTier,
  TierEvaluationStrategy,
} from '../types/crm';

export async function getActiveProgram(db: PosLocalDatabase = localDb): Promise<LoyaltyProgram> {
  await ensureCrmDefaults(db);
  const prog = await db.crmLoyaltyPrograms.toCollection().first();
  if (!prog) throw new Error('Loyalty program not configured');
  return prog;
}

export async function getLoyaltyBalance(
  customerId: string,
  db: PosLocalDatabase = localDb,
): Promise<number> {
  const entries = await db.crmLoyaltyLedger.where('customerId').equals(customerId).toArray();
  const now = Date.now();
  return entries.reduce((sum, e) => {
    if (e.expiresAt && new Date(e.expiresAt).getTime() < now && e.points > 0) {
      return sum;
    }
    return sum + e.points;
  }, 0);
}

export function calculateEarnablePoints(
  billPaise: number,
  program: LoyaltyProgram,
  tierMultiplier = 1,
  orderType: OrderType = 'dine_in',
  outletId?: string,
): number {
  if (!program.isActive) return 0;
  if (billPaise < program.minEligiblePurchasePaise) return 0;
  if (!program.eligibleOrderTypes.includes(orderType)) return 0;
  if (program.eligibleOutletIds.length > 0 && outletId && !program.eligibleOutletIds.includes(outletId)) {
    return 0;
  }
  const units = Math.floor(billPaise / program.currencyUnitPaise);
  const raw = Math.floor(units * program.pointsPerRupees * tierMultiplier);
  return Math.min(raw, program.maxPointsPerOrder);
}

export async function recordLoyaltyEntry(
  input: {
    idempotencyKey: string;
    customerId: string;
    orderId?: string;
    type: LoyaltyLedgerEntry['type'];
    points: number;
    reason: string;
    campaignId?: string;
    userId?: string;
    expiresAt?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<LoyaltyLedgerEntry> {
  const existing = await db.crmLoyaltyLedger
    .where('idempotencyKey')
    .equals(input.idempotencyKey)
    .first();
  if (existing) return existing;

  const currentBal = await getLoyaltyBalance(input.customerId, db);
  const nextBal = currentBal + input.points;
  if (nextBal < 0) {
    throw new Error('Insufficient loyalty points balance');
  }

  const entry: LoyaltyLedgerEntry = {
    id: crypto.randomUUID(),
    idempotencyKey: input.idempotencyKey,
    customerId: input.customerId,
    orderId: input.orderId,
    type: input.type,
    points: input.points,
    balanceAfter: nextBal,
    reason: input.reason,
    campaignId: input.campaignId,
    userId: input.userId,
    expiresAt: input.expiresAt,
    createdAt: new Date().toISOString(),
  };
  await db.crmLoyaltyLedger.put(entry);
  return entry;
}

export async function earnPointsForOrder(
  input: {
    orderId: string;
    customerId: string;
    billPaise: number;
    orderType: OrderType;
    outletId?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<LoyaltyLedgerEntry | null> {
  const program = await getActiveProgram(db);
  const customer = await db.crmCustomers.get(input.customerId);
  const tier = customer?.tierId ? await db.crmLoyaltyTiers.get(customer.tierId) : undefined;
  const pts = calculateEarnablePoints(
    input.billPaise,
    program,
    tier?.pointsMultiplier ?? 1,
    input.orderType,
    input.outletId,
  );
  if (pts <= 0) return null;

  const expiresAt = new Date(Date.now() + program.expiryDays * 86400000).toISOString();
  return recordLoyaltyEntry(
    {
      idempotencyKey: `earn-${input.orderId}-${input.customerId}`,
      customerId: input.customerId,
      orderId: input.orderId,
      type: 'earn',
      points: pts,
      reason: `Earned on order ${input.orderId}`,
      expiresAt,
    },
    db,
  );
}

export async function redeemPointsForOrder(
  input: {
    orderId: string;
    customerId: string;
    pointsToRedeem: number;
    billPaise: number;
  },
  db: PosLocalDatabase = localDb,
): Promise<{ entry: LoyaltyLedgerEntry; discountPaise: number }> {
  if (!Number.isInteger(input.pointsToRedeem) || input.pointsToRedeem <= 0) {
    throw new Error('Points to redeem must be a positive integer');
  }
  const program = await getActiveProgram(db);
  if (input.pointsToRedeem < program.minRedeemPoints) {
    throw new Error(`Minimum ${program.minRedeemPoints} points required to redeem`);
  }

  const balance = await getLoyaltyBalance(input.customerId, db);
  if (input.pointsToRedeem > balance) {
    throw new Error('Cannot redeem more points than available balance');
  }

  const discountPaise = input.pointsToRedeem * program.pointValuePaise;
  const maxAllowedDiscount = Math.floor((input.billPaise * program.maxRedeemPercentOfBill) / 100);
  if (discountPaise > maxAllowedDiscount) {
    throw new Error(`Redemption exceeds ${program.maxRedeemPercentOfBill}% of bill cap`);
  }

  const entry = await recordLoyaltyEntry(
    {
      idempotencyKey: `redeem-${input.orderId}-${input.customerId}`,
      customerId: input.customerId,
      orderId: input.orderId,
      type: 'redeem',
      points: -input.pointsToRedeem,
      reason: `Redeemed on order ${input.orderId}`,
    },
    db,
  );

  return { entry, discountPaise };
}

export async function reverseLoyaltyForRefund(
  orderId: string,
  customerId: string,
  db: PosLocalDatabase = localDb,
): Promise<LoyaltyLedgerEntry[]> {
  const orderEntries = await db.crmLoyaltyLedger.where('orderId').equals(orderId).toArray();
  const reversals: LoyaltyLedgerEntry[] = [];
  for (const e of orderEntries) {
    if (e.customerId !== customerId) continue;
    if (e.type === 'earn' || e.type === 'redeem') {
      let reversalPoints = -e.points;
      if (reversalPoints < 0) {
        const currentBal = await getLoyaltyBalance(customerId, db);
        reversalPoints = -Math.min(currentBal, Math.abs(reversalPoints));
      }
      if (reversalPoints === 0) continue;
      const rev = await recordLoyaltyEntry(
        {
          idempotencyKey: `rev-${e.id}`,
          customerId,
          orderId,
          type: 'refund_reversal',
          points: reversalPoints,
          reason: `Refund reversal for ${e.type} (${e.id.slice(0, 6)})`,
        },
        db,
      );
      reversals.push(rev);
    }
  }
  return reversals;
}

export async function evaluateCustomerTier(
  customerId: string,
  metrics: { lifetimeSpendPaise: number; visits: number; points: number },
  strategy: TierEvaluationStrategy = 'lifetime_spend',
  db: PosLocalDatabase = localDb,
): Promise<LoyaltyTier | null> {
  await ensureCrmDefaults(db);
  const tiers = (await db.crmLoyaltyTiers.toArray())
    .filter((t) => t.isActive)
    .sort((a, b) => b.rank - a.rank);

  const customer = await db.crmCustomers.get(customerId);
  const currentTier = customer?.tierId
    ? tiers.find((t) => t.id === customer.tierId)
    : undefined;

  const eligible = tiers.find((t) => {
    if (strategy === 'lifetime_spend') return metrics.lifetimeSpendPaise >= t.minSpendPaise;
    if (strategy === 'visits') return metrics.visits >= t.minVisits;
    return metrics.points >= t.minPoints;
  });

  if (!eligible) return currentTier ?? null;
  if (currentTier && eligible.rank < currentTier.rank && !currentTier.allowAutoDowngrade) {
    return currentTier;
  }

  if (customer && customer.tierId !== eligible.id) {
    await db.crmCustomers.update(customer.id, {
      tierId: eligible.id,
      updatedAt: new Date().toISOString(),
    });
  }
  return eligible;
}
