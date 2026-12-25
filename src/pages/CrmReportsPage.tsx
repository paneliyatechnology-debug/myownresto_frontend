import { initialPanel } from '../routes/panel';
import { PageMark } from '../components/ui/PageMark';
import { SectionNav } from '../components/ui/SectionNav';
import { ChartPie, Users, Wallet, Ticket } from '@phosphor-icons/react';
import { useState } from 'react';
import { CouponsCampaignsFeedbackTab } from '../modules/crm/components/CouponsCampaignsFeedbackTab';
import { CrmDashboardTab } from '../modules/crm/components/CrmDashboardTab';
import { CustomersTab } from '../modules/crm/components/CustomersTab';
import { LoyaltyAndWalletTab } from '../modules/crm/components/LoyaltyAndWalletTab';

type CrmSubTab = 'dashboard' | 'customers' | 'loyalty' | 'campaigns';

export function CrmReportsPage() {
  const [subTab, setSubTab] = useState<CrmSubTab>(() => initialPanel('dashboard',['customers','loyalty','campaigns']));

  return (
    <div className="space-y-4">
      <header className="page-heading"><div><PageMark /><h2>Customers & loyalty</h2><p>Customer activity, rewards and campaigns.</p></div></header>
      <div className="section-layout">
        <SectionNav<CrmSubTab> label="Customer sections" current={subTab} onSelect={setSubTab} items={[
          { id: 'dashboard', label: 'Overview', icon: ChartPie },
          { id: 'customers', label: 'Customers', icon: Users },
          { id: 'loyalty', label: 'Loyalty & wallet', icon: Wallet },
          { id: 'campaigns', label: 'Coupons & feedback', icon: Ticket },
        ]} />
        <div className="section-content">
      {subTab === 'dashboard' && <CrmDashboardTab />}
      {subTab === 'customers' && <CustomersTab />}
      {subTab === 'loyalty' && <LoyaltyAndWalletTab onOpenCustomers={() => setSubTab('customers')} />}
      {subTab === 'campaigns' && <CouponsCampaignsFeedbackTab />}
        </div>
      </div>
    </div>
  );
}
