interface PrepTicket {
  status: string;
  isVoidKot: boolean;
  items: {
    itemName: string;
    variantName?: string | null;
    notes?: string | null;
    quantity: number;
    isVoid: boolean;
    struckOff?: boolean;
  }[];
}

export function prepTotals(tickets: PrepTicket[]) {
  const totals = new Map<string, number>();
  for (const ticket of tickets) {
    if (ticket.isVoidKot || !['new', 'preparing'].includes(ticket.status)) continue;
    for (const line of ticket.items) {
      if (line.isVoid || line.struckOff || line.quantity <= 0) continue;
      const key = [line.itemName, line.variantName, line.notes?.trim()].filter(Boolean).join(' · ');
      totals.set(key, (totals.get(key) ?? 0) + Number(line.quantity));
    }
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]);
}
