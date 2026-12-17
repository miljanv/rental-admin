'use client';

import { LogOut } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';

import {
  FOOTER_NAV_ITEMS,
  MAIN_NAV_ITEMS,
  NAV_GROUPS,
  filterNavItems,
} from '@/components/layout/nav-items';
import { SidebarNav } from '@/components/layout/sidebar-nav';
import { Button } from '@/components/ui/button';
import { useOrganizationUsage } from '@/features/auth/hooks/use-organization-usage';
import { APP_NAME } from '@/lib/env';
import { useAuth } from '@/providers/auth-provider';

interface SidebarContentProps {
  onNavigate?: () => void;
}

/** Shared body of the desktop sidebar and the mobile drawer. */
export function SidebarContent({ onNavigate }: SidebarContentProps) {
  const { user, activeOrganizationId, logout } = useAuth();
  const usage = useOrganizationUsage();
  const audience = {
    role: user?.role ?? 'USER',
    hasOrganization: user?.role !== 'SUPERADMIN' || activeOrganizationId !== null,
    features: usage.data?.features ?? null,
  } as const;
  const mainItems = filterNavItems(MAIN_NAV_ITEMS, audience);
  const footerItems = filterNavItems(FOOTER_NAV_ITEMS, audience);

  const initials = (user?.username ?? '').slice(0, 2).toUpperCase();

  return (
    <div className="text-sidebar-foreground flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center px-5">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex items-center gap-2.5 outline-none focus-visible:underline"
        >
          <Image
            src="/logo.png"
            alt=""
            width={34}
            height={34}
            className="size-[34px] rounded-[10px]"
          />
          <span className="flex flex-col leading-tight">
            <span className="font-heading text-[15px] font-bold tracking-tight">{APP_NAME}</span>
            <span className="text-sidebar-foreground/55 text-[11px] font-medium">
              {user?.organizationName ?? 'Admin panel'}
            </span>
          </span>
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto pb-4">
        {NAV_GROUPS.map((group) => {
          const items = mainItems.filter((item) => item.group === group.id);

          if (items.length === 0) {
            return null;
          }

          return (
            <div key={group.id}>
              <p className="text-sidebar-foreground/40 px-[22px] pt-4 pb-1.5 text-[10px] font-semibold tracking-[0.14em] uppercase">
                {group.label}
              </p>
              <SidebarNav items={items} onNavigate={onNavigate} aria-label={group.label} />
            </div>
          );
        })}
      </div>

      <div className="border-sidebar-border border-t pt-3 pb-4">
        {footerItems.length > 0 ? (
          <SidebarNav
            items={footerItems}
            onNavigate={onNavigate}
            aria-label="Alarm centar i podešavanja"
          />
        ) : null}
        <div className="bg-sidebar-accent/60 mx-3 mt-3 flex items-center gap-2.5 rounded-xl p-2.5">
          <span className="bg-sidebar-accent text-sidebar-primary flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold">
            {initials}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[13px] font-semibold">{user?.username}</span>
            <span className="text-sidebar-foreground/55 block truncate text-[11.5px]">
              {user?.organizationName ?? 'Superadmin'}
            </span>
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground shrink-0"
            aria-label="Odjava"
            title="Odjava"
            onClick={() => {
              onNavigate?.();
              logout();
            }}
          >
            <LogOut className="size-4" aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}
