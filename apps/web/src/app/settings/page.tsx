import type { Metadata } from 'next';

import { AlarmThresholdsForm } from '@/features/alarms/components/alarm-thresholds-form';
import { ChangePasswordCard } from '@/features/auth/components/change-password-card';
import { CompanyProfileCard } from '@/features/company-profile/components/company-profile-card';
import { PaymentCardsCard } from '@/features/payment-cards/components/payment-cards-card';
import { SefSettingsCard } from '@/features/sef/components/sef-settings-card';

export const metadata: Metadata = {
  title: 'Podešavanja',
};

export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <CompanyProfileCard />
      <SefSettingsCard />
      <AlarmThresholdsForm />
      <PaymentCardsCard />
      <ChangePasswordCard />
    </div>
  );
}
