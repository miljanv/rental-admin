import type { OrganizationFeature, OrganizationFeaturesDto, UserRole } from '@rental-admin/shared';
import {
  Bell,
  ChartNoAxesCombined,
  ClipboardCheck,
  FileBadge,
  FileText,
  Fuel,
  Inbox,
  Send,
  LayoutDashboard,
  Megaphone,
  ReceiptText,
  Route,
  Settings2,
  ScrollText,
  ShieldCheck,
  Store,
  Bus,
  UserRound,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  description: string;
  emphasis?: 'alert';
  /** Shown only to a superadmin. Every other item is a screen of one organization's data. */
  access?: 'superadmin';
  /** A live count shown next to the title. */
  badge?: 'pendingDriverReports' | 'workshopUpdates';
  /** A paid extra: shown only to organizations that have it switched on. */
  feature?: OrganizationFeature;
}

/** Single source of truth for the sidebar and the breadcrumb labels. */
export const NAV_ITEMS: NavItem[] = [
  {
    title: 'Kontrolna tabla',
    href: '/',
    icon: LayoutDashboard,
    description: 'Vožnje, finansije i rokovi',
  },
  {
    title: 'Vožnje',
    href: '/trips',
    icon: Route,
    description: 'Pojedinačne i ponavljajuće vožnje',
  },
  {
    title: 'Dozvole',
    href: '/permits',
    icon: FileBadge,
    description: 'Dozvole ministarstva: zaduženje, rok i razduženje',
  },
  {
    title: 'Unosi vozača',
    href: '/driver-reports',
    icon: ClipboardCheck,
    description: 'Kilometraža i troškovi koje su poslali vozači',
    badge: 'pendingDriverReports',
  },
  {
    title: 'Zaposleni',
    href: '/drivers',
    icon: UserRound,
    description: 'Evidencija zaposlenih',
  },
  {
    title: 'Majstori',
    href: '/mechanics',
    icon: Wrench,
    description: 'Radionica: majstori i njihov pristup',
    feature: 'workshop',
  },
  {
    title: 'Vozila',
    href: '/vehicles',
    icon: Bus,
    description: 'Vozni park i osnovni podaci',
    badge: 'workshopUpdates',
  },
  {
    title: 'Gorivo',
    href: '/fuel',
    icon: Fuel,
    description: 'Sipanja za sva vozila, sa grupnih računa',
  },
  {
    title: 'Troškovi',
    href: '/expenses',
    icon: ReceiptText,
    description: 'Računi, keš i zajednički troškovi firme',
  },
  {
    title: 'Ulazni računi',
    href: '/incoming-invoices',
    icon: Inbox,
    description: 'Računi dobavljača sa SEF-a',
    feature: 'sef',
  },
  {
    title: 'Izlazni računi',
    href: '/outgoing-invoices',
    icon: Send,
    description: 'Računi poslati kupcima preko SEF-a',
    feature: 'sef',
  },
  {
    title: 'Partneri - Kupci',
    href: '/partners',
    icon: Users,
    description: 'Naručioci prevoza',
  },
  {
    title: 'Dobavljači',
    href: '/suppliers',
    icon: Store,
    description: 'Evidencija dobavljača',
  },
  {
    title: 'Finansije',
    href: '/finance',
    icon: Wallet,
    description: 'Transakcije, izveštaji i avansi',
  },
  {
    title: 'Ugovori',
    href: '/contracts',
    icon: FileText,
    description: 'Ugovori o prevozu putnika',
  },
  {
    title: 'Analitika',
    href: '/analytics',
    icon: ChartNoAxesCombined,
    description: 'Pregled poslovanja',
  },
  {
    title: 'Firme i korisnici',
    href: '/admin',
    icon: ShieldCheck,
    description: 'Upravljanje firmama i nalozima',
    access: 'superadmin',
  },
  {
    title: 'Dnevnik aktivnosti',
    href: '/admin/audit',
    icon: ScrollText,
    description: 'Ko je šta i kada uradio',
    access: 'superadmin',
  },
  {
    title: 'Obaveštenja',
    href: '/admin/announcements',
    icon: Megaphone,
    description: 'Baneri za korisnike',
    access: 'superadmin',
  },
  {
    title: 'Alarm centar',
    href: '/alarms',
    icon: Bell,
    description: 'Svi rokovi zaposlenih i vozila',
    emphasis: 'alert',
  },
  {
    title: 'Podešavanja',
    href: '/settings',
    icon: Settings2,
    description: 'Pragovi upozorenja po tipu dokumenta',
  },
];

export const isActiveRoute = (pathname: string, href: string): boolean =>
  href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);

/** The nav item for a page; the most specific one wins, so `/admin/audit` is not also `/admin`. */
export const findActiveNavHref = (pathname: string, items: NavItem[] = NAV_ITEMS): string | null =>
  items
    .filter((item) => isActiveRoute(pathname, item.href))
    .reduce<string | null>(
      (best, item) => (best === null || item.href.length > best.length ? item.href : best),
      null,
    );

export const MAIN_NAV_ITEMS = NAV_ITEMS.filter(
  (item) => item.href !== '/settings' && item.href !== '/alarms',
);
export const FOOTER_NAV_ITEMS = NAV_ITEMS.filter(
  (item) => item.href === '/alarms' || item.href === '/settings',
);

export interface NavAudience {
  role: UserRole;
  /** A superadmin has to pick an organization before any business screen has data. */
  hasOrganization: boolean;
  /** Paid extras of the organization in view; null while unknown or with none chosen. */
  features?: OrganizationFeaturesDto | null;
}

/** Which nav items a signed-in user gets to see. */
export const filterNavItems = (items: NavItem[], audience: NavAudience): NavItem[] =>
  items.filter((item) => {
    if (item.access === 'superadmin') {
      return audience.role === 'SUPERADMIN';
    }

    if (item.feature && !audience.features?.[item.feature]) {
      return false;
    }

    return audience.role !== 'SUPERADMIN' || audience.hasOrganization;
  });
