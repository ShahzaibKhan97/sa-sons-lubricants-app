import React, { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Boxes,
  ClipboardList,
  CreditCard,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Tag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { OilDropLogo } from './OilDropLogo';

interface NavItem {
  to: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  ownerOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/sales', label: 'Sales & Billing', icon: Receipt },
  { to: '/purchases', label: 'Purchases', icon: ShoppingCart, ownerOnly: true },
  { to: '/products', label: 'Products & Units', icon: Package },
  { to: '/inventory', label: 'Stock Inventory', icon: Boxes },
  { to: '/rate-list', label: 'Rate List', icon: Tag },
  { to: '/customers', label: 'Customers', icon: Users },
  { to: '/suppliers', label: 'Suppliers', icon: ClipboardList, ownerOnly: true },
  { to: '/ledgers', label: 'Ledgers', icon: BookOpen, ownerOnly: true },
  { to: '/payments', label: 'Payments & Receipts', icon: CreditCard, ownerOnly: true },
  { to: '/cash-book', label: 'Cash Book & Expenses', icon: Wallet, ownerOnly: true },
  { to: '/reports', label: 'Reports', icon: BarChart3, ownerOnly: true },
  { to: '/audit-history', label: 'Edit History', icon: History, ownerOnly: true },
  { to: '/settings', label: 'Business Settings', icon: Settings, ownerOnly: true },
];

export const AppLayout: React.FC = () => {
  const { shop, logoUrl, membership, isOwner, user, signOut } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => !item.ownerOnly || isOwner);
  const mobileBottomNav = visibleNav.filter((item) =>
    ['/', '/sales', '/inventory', '/rate-list'].includes(item.to)
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-navy-900 text-white border-r border-navy-800">
        <div className="px-5 py-4 border-b border-navy-800 flex items-center gap-3">
          <OilDropLogo size={42} logoUrl={logoUrl} />
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-white truncate">
              {shop?.name || 'S A & Sons Lubricants'}
            </div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-gold-400">
              {membership?.role === 'owner' ? 'Owner Console' : 'Staff Access'}
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                    isActive
                      ? 'bg-gold-500 text-navy-950 font-semibold shadow-sm'
                      : 'text-slate-200 hover:bg-navy-800 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-navy-800 bg-navy-950/60">
          <div className="px-2 pb-2">
            <div className="text-xs font-medium text-slate-200 truncate">
              {membership?.full_name || user?.email}
            </div>
            <div className="text-[11px] text-slate-400 truncate">{user?.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-navy-800 hover:bg-red-700/80 text-slate-100 transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="no-print lg:hidden sticky top-0 z-30 bg-navy-900 text-white border-b border-gold-500/40 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <OilDropLogo size={34} logoUrl={logoUrl} />
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">
              {shop?.name || 'S A & Sons Lubricants'}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-gold-400 font-semibold">
              {membership?.role === 'owner' ? 'Owner' : 'Staff'}
            </div>
          </div>
        </div>
        <button
          type="button"
          aria-label="Open navigation menu"
          onClick={() => setMobileMenuOpen(true)}
          className="p-2 rounded-lg bg-navy-800 text-gold-400 hover:bg-navy-700 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="no-print lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-navy-900 text-white flex flex-col h-full shadow-2xl">
            <div className="px-4 py-4 border-b border-navy-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <OilDropLogo size={36} logoUrl={logoUrl} />
                <span className="text-sm font-bold truncate">
                  {shop?.name || 'S A & Sons Lubricants'}
                </span>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg bg-navy-800 text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                        isActive
                          ? 'bg-gold-500 text-navy-950 font-semibold'
                          : 'text-slate-200 hover:bg-navy-800'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-3 border-t border-navy-800">
              <div className="text-xs text-slate-300 mb-2 truncate">{user?.email}</div>
              <button
                type="button"
                onClick={() => void signOut()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold bg-navy-800 text-white cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 lg:pl-64 pb-20 lg:pb-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom Quick Nav */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 flex justify-around py-1.5 px-1">
        {mobileBottomNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center px-2 py-1 rounded-lg text-[11px] font-medium min-w-[64px] ${
                  isActive ? 'text-navy-900 font-bold' : 'text-slate-500'
                }`
              }
            >
              <Icon className="w-4 h-4 mb-0.5" />
              <span className="truncate">{item.label.split(' ')[0]}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center px-2 py-1 rounded-lg text-[11px] font-medium text-slate-500 min-w-[64px] cursor-pointer"
        >
          <Menu className="w-4 h-4 mb-0.5" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
};
