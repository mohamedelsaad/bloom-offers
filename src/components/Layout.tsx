import clsx from 'clsx';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, CalendarDays, FileSpreadsheet, GitCompare, LayoutDashboard, ListChecks, LogOut, Menu, Settings, Tags, X } from 'lucide-react';
import { listOffersNeedingUpdate } from '../data/api';
import { displayUser, useAuth } from '../lib/auth';
import { fmtMonth } from '../lib/dates';
import { useMonth } from '../lib/month';
import { supabase } from '../lib/supabase';
import { OfferDrawerHost } from './OfferDrawer';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/offers', label: 'Offers', icon: Tags },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/upload', label: 'Upload sheet', icon: FileSpreadsheet },
  { to: '/compare', label: 'Compare versions', icon: GitCompare },
  { to: '/skus', label: 'SKU lists', icon: ListChecks },
  { to: '/report', label: 'Monthly report', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Logo({ className }: { className?: string }) {
  return (
    <div className={clsx('flex items-center gap-2', className)}>
      <img src="./favicon.svg" alt="" className="h-8 w-8" />
      <div className="leading-tight">
        <div className="text-sm font-bold tracking-wide text-bloom-700">BLOOM</div>
        <div className="text-[11px] text-slate-500">Promo & SKU Manager</div>
      </div>
    </div>
  );
}

export function MonthPicker() {
  const { month, setMonth, campaigns } = useMonth();
  const options = Array.from(new Set([month, ...campaigns.map((c) => c.month.slice(0, 7))])).sort().reverse();
  return (
    <select className="input w-auto py-1.5 font-medium" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
      {options.map((m) => (
        <option key={m} value={m}>
          {fmtMonth(m)}{campaigns.some((c) => c.month.startsWith(m)) ? '' : ' (no sheet yet)'}
        </option>
      ))}
    </select>
  );
}

export function Layout() {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const { data: alerts = [] } = useQuery({ queryKey: ['alerts'], queryFn: listOffersNeedingUpdate, refetchInterval: 120000 });
  const nav = (
    <nav className="flex flex-col gap-1">
      {NAV.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={() => setOpen(false)}
          className={({ isActive }) =>
            clsx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium', isActive ? 'bg-bloom-50 text-bloom-700' : 'text-slate-600 hover:bg-slate-100')
          }
        >
          <Icon className="h-4 w-4" />
          <span className="flex-1">{label}</span>
          {to === '/offers' && alerts.length > 0 && (
            <span className="rounded-full bg-bloom-600 px-1.5 text-xs font-semibold text-white" title="Offers changed after Shopify setup">{alerts.length}</span>
          )}
        </NavLink>
      ))}
    </nav>
  );
  return (
    <div className="flex min-h-full">
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white p-4 lg:flex">
        <Logo className="mb-6 px-2" />
        {nav}
        <div className="mt-auto border-t border-slate-100 pt-3 text-sm">
          <div className="px-3 text-slate-500">Signed in as <span className="font-medium text-slate-700">{displayUser(session)}</span></div>
          <button onClick={() => supabase.auth.signOut()} className="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-slate-600 hover:bg-slate-100">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/30" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 flex h-full w-64 flex-col bg-white p-4 shadow-xl">
            <div className="mb-6 flex items-center justify-between"><Logo /><button onClick={() => setOpen(false)}><X className="h-5 w-5" /></button></div>
            {nav}
            <button onClick={() => supabase.auth.signOut()} className="mt-auto flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2 backdrop-blur">
          <button className="rounded-lg p-1.5 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Menu"><Menu className="h-5 w-5" /></button>
          <Logo className="lg:hidden" />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-xs text-slate-500 sm:inline">Campaign month</span>
            <MonthPicker />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
      <OfferDrawerHost />
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function useCampaignLabel() {
  const { month } = useMonth();
  return fmtMonth(month);
}
