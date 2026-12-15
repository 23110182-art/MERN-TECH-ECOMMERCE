import express from 'express';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import { env } from './config/environment.js';
import { AppError } from './utils/appError.js';
import { globalErrorHandler } from './middlewares/error.middleware.js';
import { protect } from './middlewares/auth.middleware.js';
import { authorize, scopeBranch } from './middlewares/rbac.middleware.js';
import authRoutes from './modules/auth/auth.routes.js';
import branchRoutes from './modules/branches/branch.routes.js';
import categoryRoutes from './modules/categories/category.routes.js';
import productRoutes from './modules/products/product.routes.js';
import inventoryRoutes from './modules/inventory/inventory.routes.js';
import serialRoutes from './modules/serials/serial.routes.js';
import orderRoutes from './modules/orders/order.routes.js';
import warrantyRoutes from './modules/warranty/warranty.routes.js';
import userRoutes from './modules/users/user.routes.js';
import analyticsRoutes from './modules/analytics/analytics.routes.js';
import posShiftRoutes from './modules/shifts/posShift.routes.js';
import settlementRoutes from './modules/accounting/settlement.routes.js';
import auditLogRoutes from './modules/audit/auditLog.routes.js';
import approvalRoutes from './modules/approvals/approval.routes.js';
import complaintRoutes from './modules/complaints/complaint.routes.js';
import rosterRoutes from './modules/roster/roster.routes.js';
import hqRoutes from './modules/hq/hq.routes.js';
import procurementRoutes from './modules/procurement/procurement.routes.js';
import financeRoutes from './modules/finance/finance.routes.js';
import cartRoutes from './modules/cart/cart.routes.js';
import reviewRoutes from './modules/reviews/review.routes.js';
import deliveryRoutes from './modules/delivery/delivery.routes.js';
import promotionRoutes from './modules/promotions/promotion.routes.js';
import loyaltyRoutes from './modules/loyalty/loyalty.routes.js';
import cashflowRoutes from './modules/accounting/cashflow.routes.js';
import { auditMutation } from './modules/audit/auditMutation.middleware.js';

const app = express();

// Security HTTP headers (cho phép nạp ảnh static cross-origin từ Frontend)
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);

// CORS configuration
app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  })
);

// Body and Cookie Parsers
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Static files for uploaded product images
app.use('/uploads', express.static(path.resolve('uploads')));

// Development logging
if (env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Health check endpoint
app.get(`${env.API_PREFIX}/health`, (req, res) => {
  res.status(200).json({
    success: true,
    statusCode: 200,
    message: 'Omnichannel Retail Backend API is running smoothly',
    timestamp: new Date().toISOString()
  });
});

// Mount Module Routes
app.use(env.API_PREFIX, auditMutation);
app.use(`${env.API_PREFIX}/auth`, authRoutes);
app.use(`${env.API_PREFIX}/branches`, branchRoutes);
app.use(`${env.API_PREFIX}/categories`, categoryRoutes);
app.use(`${env.API_PREFIX}/products`, productRoutes);
app.use(`${env.API_PREFIX}/inventory`, inventoryRoutes);
app.use(`${env.API_PREFIX}/serials`, serialRoutes);
app.use(`${env.API_PREFIX}/orders`, orderRoutes);
app.use(`${env.API_PREFIX}/warranty`, warrantyRoutes);
app.use(`${env.API_PREFIX}/users`, userRoutes);
app.use(`${env.API_PREFIX}/analytics`, analyticsRoutes);
app.use(`${env.API_PREFIX}/shifts`, posShiftRoutes);
app.use(`${env.API_PREFIX}/settlements`, settlementRoutes);
app.use(`${env.API_PREFIX}/audit-logs`, auditLogRoutes);
app.use(`${env.API_PREFIX}/approvals`, approvalRoutes);
app.use(`${env.API_PREFIX}/complaints`, complaintRoutes);
app.use(`${env.API_PREFIX}/roster`, rosterRoutes);
app.use(`${env.API_PREFIX}/hq/finance`, financeRoutes);
app.use(`${env.API_PREFIX}/hq`, hqRoutes);
app.use(`${env.API_PREFIX}/procurement`, procurementRoutes);
app.use(`${env.API_PREFIX}/cart`, cartRoutes);
app.use(`${env.API_PREFIX}/reviews`, reviewRoutes);
app.use(`${env.API_PREFIX}/deliveries`, deliveryRoutes);
app.use(`${env.API_PREFIX}/promotions`, promotionRoutes);
app.use(`${env.API_PREFIX}/loyalty`, loyaltyRoutes);
app.use(`${env.API_PREFIX}/cashflow`, cashflowRoutes);

// Internal routes for integration testing RBAC and data scoping
app.get(`${env.API_PREFIX}/test/admin-only`, protect, authorize('SUPER_ADMIN'), (req, res) => {
  res.status(200).json({ success: true, message: 'Super admin access granted' });
});

app.get(`${env.API_PREFIX}/test/scoped-branch`, protect, scopeBranch, (req, res) => {
  res.status(200).json({
    success: true,
    scopedBranchId: req.scopedBranchId,
    branchId: req.query?.branchId
  });
});

// Unhandled route handler (404)
app.all('*', (req, res, next) => {
  next(new AppError(`Đường dẫn '${req.originalUrl}' không tồn tại trên máy chủ.`, 404, 'ROUTE_NOT_FOUND'));
});

// Global Error Handler Middleware
app.use(globalErrorHandler);

export default app;
