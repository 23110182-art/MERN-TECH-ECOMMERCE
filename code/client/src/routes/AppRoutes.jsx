import { Routes, Route, Navigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import StorefrontLayout from '../layouts/StorefrontLayout.jsx';
import PortalLayout from '../layouts/PortalLayout.jsx';
import RoleProtectedRoute from '../components/common/RoleProtectedRoute.jsx';

// Storefront Pages (Phase 1)
import HomePage from '../pages/storefront/HomePage.jsx';
import CategoryPage from '../pages/storefront/CategoryPage.jsx';
import ProductDetailPage from '../pages/storefront/ProductDetailPage.jsx';
import ComparePage from '../pages/storefront/ComparePage.jsx';
import WarrantyCheckPage from '../pages/storefront/WarrantyCheckPage.jsx';
import OrderTrackingPage from '../pages/storefront/OrderTrackingPage.jsx';
import CartPage from '../pages/storefront/CartPage.jsx';
import CheckoutPage from '../pages/storefront/CheckoutPage.jsx';
import NotFoundPage from '../pages/storefront/NotFoundPage.jsx';
import CheckoutSuccessPage from '../pages/storefront/CheckoutSuccessPage.jsx';

// Auth Pages (P-00, P-16, P-17)
import LoginPage from '../pages/auth/LoginPage.jsx';
import RegisterPage from '../pages/auth/RegisterPage.jsx';
import ForgotPasswordPage from '../pages/auth/ForgotPasswordPage.jsx';
import ResetPasswordPage from '../pages/auth/ResetPasswordPage.jsx';

// Customer Account Pages (P-18)
import ProfilePage from '../pages/account/ProfilePage.jsx';
import OrdersPage from '../pages/account/OrdersPage.jsx';
import OrderDetailPage from '../pages/account/OrderDetailPage.jsx';

// Branch & POS Portal Pages (Phase 2 & P-20)
import PosPage from '../pages/portal/PosPage.jsx';
import BranchInventoryPage from '../pages/portal/BranchInventoryPage.jsx';
import WarrantyReceptionPage from '../pages/portal/WarrantyReceptionPage.jsx';
import StockTransferPage from '../pages/portal/StockTransferPage.jsx';
import BranchOrdersPage from '../pages/portal/BranchOrdersPage.jsx';

// HQ Admin & Operations Pages (Phase 3)
import AdminProductsPage from '../pages/portal/AdminProductsPage.jsx';
import SerialImportPage from '../pages/portal/SerialImportPage.jsx';
import OrderDispatchPage from '../pages/portal/OrderDispatchPage.jsx';
import AdminBranchesUsersPage from '../pages/portal/AdminBranchesUsersPage.jsx';
import AdminAnalyticsPage from '../pages/portal/AdminAnalyticsPage.jsx';
import PosShiftReportPage from '../pages/portal/PosShiftReportPage.jsx';
import InterBranchSettlementPage from '../pages/portal/InterBranchSettlementPage.jsx';
import AuditTrailPage from '../pages/portal/AuditTrailPage.jsx';
import MyPerformancePage from '../pages/portal/MyPerformancePage.jsx';
import BranchStaffPage from '../pages/portal/BranchStaffPage.jsx';
import ManagerApprovalsPage from '../pages/portal/ManagerApprovalsPage.jsx';
import BranchStocktakePage from '../pages/portal/BranchStocktakePage.jsx';
import BranchAnalyticsPage from '../pages/portal/BranchAnalyticsPage.jsx';
import BranchComplaintsPage from '../pages/portal/BranchComplaintsPage.jsx';
import BranchRosterPage from '../pages/portal/BranchRosterPage.jsx';
import HqCommandCenterPage from '../pages/portal/HqCommandCenterPage.jsx';
import HqProcurementPage from '../pages/portal/HqProcurementPage.jsx';
import HqSupplyChainPage from '../pages/portal/HqSupplyChainPage.jsx';
import HqFinancePage from '../pages/portal/HqFinancePage.jsx';
import BranchCashflowPage from '../pages/portal/BranchCashflowPage.jsx';
import DeliveryPage from '../pages/portal/DeliveryPage.jsx';
import AdminPromotionsPage from '../pages/portal/AdminPromotionsPage.jsx';
import LoyaltyAdminPage from '../pages/portal/LoyaltyAdminPage.jsx';
import LoyaltyPage from '../pages/account/LoyaltyPage.jsx';

const PortalIndexRedirect = () => {
  const user = useSelector((state) => state.auth?.user);
  if (user?.role === 'SUPER_ADMIN') {
    return <Navigate to="/portal/hq/command-center" replace />;
  }
  if (user?.role === 'SHIPPER') return <Navigate to="/portal/delivery" replace />;
  return <Navigate to="/portal/pos" replace />;
};

export const AppRoutes = () => {
  return (
    <Routes>
      {/* 1. Branch Portal & Web POS Routes (Phase 2 + Phase 3 + P-20) */}
      <Route element={<RoleProtectedRoute allowedRoles={['STAFF', 'BRANCH_MANAGER', 'SUPER_ADMIN', 'SHIPPER']} />}>
        <Route path="/portal" element={<PortalLayout />}>
          <Route index element={<PortalIndexRedirect />} />
          <Route path="delivery" element={<DeliveryPage />} />

          {/* Operations & Counter (Phase 2) */}
          <Route element={<RoleProtectedRoute allowedRoles={['STAFF', 'BRANCH_MANAGER', 'SUPER_ADMIN']} />}>
            <Route path="pos" element={<PosPage />} />
            <Route path="warranty-reception" element={<WarrantyReceptionPage />} />
            <Route path="branch/orders" element={<BranchOrdersPage />} />
            <Route path="shifts" element={<PosShiftReportPage />} />
            <Route path="my-performance" element={<MyPerformancePage />} />
            <Route path="manager/approvals" element={<ManagerApprovalsPage />} />
            <Route path="branch/roster" element={<BranchRosterPage />} />
            <Route path="admin/orders-dispatch" element={<OrderDispatchPage />} />
          </Route>

          {/* Branch Manager & Super Admin Operations */}
          <Route element={<RoleProtectedRoute allowedRoles={['BRANCH_MANAGER', 'SUPER_ADMIN']} />}>
            <Route path="inventory" element={<BranchInventoryPage />} />
            <Route path="branch/transfers" element={<StockTransferPage />} />
            <Route path="branch/stocktaking" element={<BranchStocktakePage />} />
            <Route path="branch/complaints" element={<BranchComplaintsPage />} />
            <Route path="settlements" element={<InterBranchSettlementPage />} />
            <Route path="cashflow" element={<BranchCashflowPage />} />
            <Route path="admin/audit-logs" element={<AuditTrailPage />} />
            <Route path="branch/staff" element={<BranchStaffPage />} />
            <Route path="branch/analytics" element={<BranchAnalyticsPage />} />
          </Route>

          {/* HQ Administration & Operations (SUPER_ADMIN Only) */}
          <Route element={<RoleProtectedRoute allowedRoles={['SUPER_ADMIN']} />}>
            <Route path="hq/command-center" element={<HqCommandCenterPage />} />
            <Route path="hq/procurement" element={<HqProcurementPage />} />
            <Route path="hq/supply-chain" element={<HqSupplyChainPage />} />
            <Route path="hq/finance" element={<HqFinancePage />} />
            <Route path="admin/import-serials" element={<SerialImportPage />} />
            <Route path="admin/products" element={<AdminProductsPage />} />
            <Route path="admin/branches-rbac" element={<AdminBranchesUsersPage />} />
            <Route path="admin/analytics" element={<AdminAnalyticsPage />} />
            <Route path="admin/promotions" element={<AdminPromotionsPage />} />
            <Route path="admin/loyalty" element={<LoyaltyAdminPage />} />
          </Route>
        </Route>
      </Route>

      {/* 2. Storefront Layout Routes */}
      <Route element={<StorefrontLayout />}>
        {/* Public Storefront */}
        <Route path="/" element={<HomePage />} />
        <Route path="/category/:slug" element={<CategoryPage />} />
        <Route path="/product/:slug" element={<ProductDetailPage />} />
        <Route path="/compare" element={<ComparePage />} />
        <Route path="/warranty-check" element={<WarrantyCheckPage />} />
        <Route path="/order-tracking" element={<OrderTrackingPage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/checkout" element={<CheckoutPage />} />
        <Route path="/checkout/success" element={<CheckoutSuccessPage />} />

        {/* Public Auth Routes (P-00, P-16, P-17) */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        {/* Customer Protected Account Routes (P-18) */}
        <Route element={<RoleProtectedRoute allowedRoles={['CUSTOMER', 'SUPER_ADMIN']} />}>
          <Route path="/account/profile" element={<ProfilePage />} />
          <Route path="/account/orders" element={<OrdersPage />} />
          <Route path="/account/orders/:id" element={<OrderDetailPage />} />
        </Route>
        <Route element={<RoleProtectedRoute allowedRoles={['CUSTOMER']} />}>
          <Route path="/account/loyalty" element={<LoyaltyPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
};

export default AppRoutes;
