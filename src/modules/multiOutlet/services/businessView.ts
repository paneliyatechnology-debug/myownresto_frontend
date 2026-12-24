import { createContext, useContext } from 'react';
import type { AppRouteMeta } from '../../../routes/appRouter';
import { serviceProfile, type ServiceProfile } from './serviceProfiles';

const counters = {
  qsr: 'Counter', cafe: 'Café', food_truck: 'Truck', bakery: 'Bakery',
  shop: 'Store', cloud_kitchen: 'Kitchen', dine_in: 'Restaurant', other: 'Business',
};

export function businessView(profile: ServiceProfile) {
  const retail = profile.type === 'shop';
  const name = counters[profile.type] || 'Business';
  const standard = profile.type === 'dine_in';
  const labels: Partial<Record<AppRouteMeta['id'], string>> = {
    home: 'Dashboard',
    ...(!standard && {
      pos: retail ? 'Counter POS' : `${name} POS`,
      orders: retail ? 'Sales & settlement' : `${name} orders`,
      menu: retail ? 'Products & pricing' : profile.type === 'bakery' ? 'Bakery products' : `${name} menu`,
      inventory: retail ? 'Stock & shifts' : `${name} inventory`,
      reports: retail ? 'Sales & stock reports' : `${name} reports`,
      online_orders: retail ? 'Online store & QR' : 'Online orders & QR',
      growth: profile.tables ? 'Channels & bookings' : 'Channels & plans',
      crm: 'Customers & loyalty',
      staff: `${name} team`,
      settings: `${name} settings`,
      ...(profile.tables && { tables: `${name} floor` }),
      ...(profile.type === 'bakery' && { kds: 'Production tickets' }),
    }),
  };
  const label = (id: AppRouteMeta['id'], fallback: string) => labels[id] ?? fallback;
  const section = (value: string) => value === 'Restaurant Setup' ? name + ' setup' : value;
  return { ...profile, retail, name, label, section };
}
export const BusinessContext = createContext(businessView(serviceProfile()));
export const useBusiness = () => useContext(BusinessContext);
