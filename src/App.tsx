import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { OilDropLogo } from './components/OilDropLogo';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AuditHistoryPage } from './pages/AuditHistoryPage';
import { BusinessSettingsPage } from './pages/BusinessSettingsPage';
import { CashBookPage } from './pages/CashBookPage';
import { DashboardPage } from './pages/DashboardPage';
import { InventoryPage } from './pages/InventoryPage';
import { LedgersPage } from './pages/LedgersPage';
import { LoginPage } from './pages/LoginPage';
import { PartiesPage } from './pages/PartiesPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ProductsPage } from './pages/ProductsPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { RateListPage } from './pages/RateListPage';
import { ReportsPage } from './pages/ReportsPage';
import { SalesPage } from './pages/SalesPage';

const OwnerRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isOwner } = useAuth();
  if (!isOwner) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
};

const AppRoutes: React.FC = () => {
  const { session, loading, membership, membershipError, signOut } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-navy-950 flex flex-col items-center justify-center text-white gap-3">
        <OilDropLogo size={56} />
        <div className="text-sm text-gold-400 font-medium">Loading S A &amp; Sons Lubricants...</div>
      </div>
    );
  }

  if (!session) {
    return <LoginPage />;
  }

  if (!membership) {
    return (
      <div className="min-h-screen bg-navy-950 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl max-w-md w-full p-6 text-center space-y-4 shadow-xl">
          <div className="flex justify-center">
            <OilDropLogo size={52} />
          </div>
          <h1 className="text-lg font-bold text-navy-900">Access Not Assigned</h1>
          <p className="text-sm text-slate-600">
            {membershipError || 'Your account does not have active access to S A & Sons Lubricants.'}
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="bg-navy-900 text-white px-5 py-2 rounded-lg text-sm font-semibold cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/rate-list" element={<RateListPage />} />
        <Route path="/sales" element={<SalesPage />} />
        <Route
          path="/purchases"
          element={
            <OwnerRoute>
              <PurchasesPage />
            </OwnerRoute>
          }
        />
        <Route path="/customers" element={<PartiesPage mode="customer" />} />
        <Route
          path="/suppliers"
          element={
            <OwnerRoute>
              <PartiesPage mode="supplier" />
            </OwnerRoute>
          }
        />
        <Route
          path="/ledgers"
          element={
            <OwnerRoute>
              <LedgersPage />
            </OwnerRoute>
          }
        />
        <Route
          path="/payments"
          element={
            <OwnerRoute>
              <PaymentsPage />
            </OwnerRoute>
          }
        />
        <Route
          path="/cash-book"
          element={
            <OwnerRoute>
              <CashBookPage />
            </OwnerRoute>
          }
        />
        <Route
          path="/reports"
          element={
            <OwnerRoute>
              <ReportsPage />
            </OwnerRoute>
          }
        />
        <Route
          path="/audit-history"
          element={
            <OwnerRoute>
              <AuditHistoryPage />
            </OwnerRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <OwnerRoute>
              <BusinessSettingsPage />
            </OwnerRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
};

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
