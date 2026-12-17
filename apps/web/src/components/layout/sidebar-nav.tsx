'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { NAV_ITEMS, findActiveNavHref, type NavItem } from '@/components/layout/nav-items';
import { PendingDriverReportsBadge } from '@/features/driver-reports/components/pending-driver-reports-badge';
import { WorkshopUpdatesBadge } from '@/features/driver-workplace/components/workshop-update-marker';
import { cn } from '@/lib/utils';

interface SidebarNavProps {
  onNavigate?: () => void;
  items?: NavItem[];
  'aria-label'?: string;
}

export function SidebarNav({
  onNavigate,
  items = NAV_ITEMS,
  'aria-label': ariaLabel = 'Main navigation',
}: SidebarNavProps) {
  const pathname = usePathname();
  const activeHref = findActiveNavHref(pathname);

  return (
    <nav aria-label={ariaLabel} className="flex flex-col gap-0.5 px-3">
      {items.map((item) => {
        const isActive = item.href === activeHref;
        const Icon = item.icon;

        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
              'focus-visible:ring-sidebar-ring/50 outline-none focus-visible:ring-2',
              isActive
                ? 'bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_2px_0_0_var(--sidebar-primary)]'
                : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
            )}
          >
            <Icon
              className={cn(
                'size-[18px] shrink-0 transition-colors',
                item.emphasis === 'alert'
                  ? 'text-[#ff6b7a]'
                  : isActive
                    ? 'text-sidebar-primary'
                    : 'text-sidebar-foreground/40 group-hover:text-sidebar-foreground',
              )}
              aria-hidden
            />
            <span className="truncate">{item.title}</span>
            {item.badge === 'pendingDriverReports' ? <PendingDriverReportsBadge /> : null}
            {item.badge === 'workshopUpdates' ? <WorkshopUpdatesBadge /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
