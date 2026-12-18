'use client';

import { useRouter, useSearchParams } from 'next/navigation';

import { PageHeader } from '@/components/common/page-header';
import { useOrganizationUsage } from '@/features/auth/hooks/use-organization-usage';
import { IssuedInvoicesPanel } from '@/features/invoices/components/issued-invoices-panel';
import { SefPurchaseInvoicesManager } from '@/features/sef/components/sef-purchase-invoices-manager';
import { SefSalesInvoicesManager } from '@/features/sef/components/sef-sales-invoices-manager';
import { cn } from '@/lib/utils';

const INVOICE_TABS = [
  { id: 'issued', label: 'Izdate', sefOnly: false },
  { id: 'received', label: 'Primljene', sefOnly: true },
  { id: 'sef', label: 'Slanja na SEF', sefOnly: true },
] as const;

type InvoicesTabId = (typeof INVOICE_TABS)[number]['id'];

const isInvoicesTab = (value: string | null): value is InvoicesTabId =>
  INVOICE_TABS.some((tab) => tab.id === value);

/**
 * "Fakture": invoices as documents. Izdate lists every outgoing invoice (SEF or not), Primljene the
 * suppliers' SEF invoices, and Slanja na SEF each sending attempt. The tab lives in `?tab=` so old
 * links to the separate SEF pages land on the right one.
 */
export function InvoicesScreen() {
  const router = useRouter();
  const tabParam = useSearchParams().get('tab');
  const usage = useOrganizationUsage();
  const sefEnabled = Boolean(usage.data?.features.sef);
  const tabs = INVOICE_TABS.filter((tab) => sefEnabled || !tab.sefOnly);
  const requested = isInvoicesTab(tabParam) ? tabParam : 'issued';
  const activeTab = tabs.some((tab) => tab.id === requested) ? requested : 'issued';

  return (
    <>
      <PageHeader
        title="Fakture"
        description="Izdate fakture kupcima i računi dobavljača na jednom mestu. Faktura se izdaje na vožnji."
      />

      {tabs.length > 1 ? (
        <div className="mb-6 flex gap-1 overflow-x-auto border-b" role="tablist">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() =>
                router.replace(tab.id === 'issued' ? '/invoices' : `/invoices?tab=${tab.id}`, {
                  scroll: false,
                })
              }
              className={cn(
                'shrink-0 border-b-2 px-3 py-2 text-sm transition-colors',
                activeTab === tab.id
                  ? 'border-primary text-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground border-transparent',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      ) : null}

      {activeTab === 'issued' ? <IssuedInvoicesPanel sefEnabled={sefEnabled} /> : null}
      {activeTab === 'received' ? <SefPurchaseInvoicesManager embedded /> : null}
      {activeTab === 'sef' ? <SefSalesInvoicesManager embedded /> : null}
    </>
  );
}
