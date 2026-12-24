import { Bread, Coffee, CookingPot, ForkKnife, Receipt, SquaresFour, Storefront, Truck } from '@phosphor-icons/react';
import { SelectDropdown } from '../../../components/SelectDropdown';
import './business-type.css';
import type { OutletType } from '../types/multiOutlet';
import { businessTypes, serviceProfile } from '../services/serviceProfiles';

const icons = {
  dine_in: ForkKnife, qsr: Receipt, food_truck: Truck, shop: Storefront,
  cloud_kitchen: CookingPot, cafe: Coffee, bakery: Bread, other: SquaresFour,
};

const options = (Object.keys(businessTypes) as OutletType[]).map(value => {
  const Icon = icons[value];
  return { value, label: businessTypes[value], icon: <Icon aria-hidden size={20} weight="duotone" /> };
});

export function BusinessType({ value = 'dine_in', onChange }: {
  value?: OutletType | '';
  onChange: (value: OutletType) => void;
}) {
  const profile = serviceProfile(value || undefined);
  return <div className="business-type text-sm">
    <span className="block mb-1.5 font-semibold">Business type</span>
    <SelectDropdown required ariaLabel="Business type" placeholder="Select your business type"
      placeholderIcon={<Storefront size={20} aria-hidden />} options={options}
      value={value} onChange={key => onChange(key as OutletType)} searchable={false}
      buttonClassName="business-trigger" menuHeight={380} />
    {value && <><p className="mt-2 text-xs leading-5 text-[#36564a]">
      {value === 'cafe' ? 'Select a table and look up a regular customer. Track drinks and dishes in the prep queue.'
        : value === 'bakery' ? 'Group production quantities by item. Track new ingredients by batch and expiry.'
        : value === 'cloud_kitchen' ? 'Start with delivery details. Filter kitchen tickets by delivery or pickup.'
        : value === 'qsr' ? 'Start with takeaway. Favorites appear first and KOT & hold opens the next bill.'
        : value === 'food_truck' ? 'Start with takeaway and favorites. Count stock and review shift payments.'
        : profile.tables ? 'Start on the floor plan when tables are available. Takeaway and delivery are also available.'
        : profile.kitchen ? 'No tables. Start with ' + (profile.first === 'delivery' ? 'delivery' : 'takeaway') + ' and send kitchen tickets as needed.'
        : 'Sell at the counter or deliver. Hold a sale or collect payment directly without tables or kitchen tickets.'}
    </p>
    <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold text-[#204e40]">
      {[profile.tables ? 'Floor plan' : 'Table-free', profile.kitchen ? 'Kitchen tickets' : 'Direct billing', 'Delivery'].map(feature =>
        <span key={feature} className="rounded-md bg-[#dfeee5] px-2 py-1">{feature}</span>)}
    </div></>}
  </div>;
}
