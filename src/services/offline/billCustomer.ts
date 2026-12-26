export function billCustomer({customerName, customerPhone}: {customerName?: unknown; customerPhone?: unknown}) {
  const name = typeof customerName === 'string' ? customerName.trim().slice(0, 100) : '';
  const phone = typeof customerPhone === 'string' ? customerPhone.replace(/[\s()-]/g, '') : '';
  return {
    ...(name && { customerName: name }),
    ...(/^(?:\+91)?\d{10}$/.test(phone) && { customerPhone: phone }),
  };
}
