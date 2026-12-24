export function resolveServerOutletId(
  assignedId: string,
  selectedId: string | null,
  outlets: Array<{ id: string; isActive: boolean }>,
): string {
  const isAvailable = (id: string) => outlets.some((outlet) => outlet.id === id && outlet.isActive);
  if (selectedId && isAvailable(selectedId)) return selectedId;
  if (assignedId && isAvailable(assignedId)) return assignedId;
  throw new Error('Your assigned outlet is not available. Select an active outlet or contact your administrator.');
}
