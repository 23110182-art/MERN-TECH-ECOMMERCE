import 'dotenv/config';
import mongoose from 'mongoose';
import { Branch } from '../modules/branches/branch.model.js';
import { BranchInventory } from '../modules/inventory/inventory.model.js';
import { Category } from '../modules/categories/category.model.js';
import { Delivery } from '../modules/delivery/delivery.model.js';
import { DeliveryService } from '../modules/delivery/delivery.service.js';
import { FULFILLMENT_METHODS, Order, ORDER_STATUS, ORDER_TYPES, PAYMENT_METHODS } from '../modules/orders/order.model.js';
import { Product } from '../modules/products/product.model.js';
import { Promotion } from '../modules/promotions/promotion.model.js';
import { User, USER_ROLES } from '../modules/users/user.model.js';

const shipperEmail = 'shipper.demo@techstore.com';
const orderCode = 'ORD-DEMO-VANHANH-001';
const couponCode = 'DEMO100';
const campaignName = '[Demo] Giảm tự động 50.000 đồng';

async function findOrCreate(Model, filter, data) {
  return await Model.findOne(filter) || Model.create({ ...filter, ...data });
}

async function seedOperations() {
  const branch = await Branch.findOne({ branchCode: 'BR-Q1', isActive: true });
  const admin = await User.findOne({ role: USER_ROLES.SUPER_ADMIN, isActive: true }).select('fullName email role').lean();
  if (!branch || !admin) throw new Error('Cần có chi nhánh BR-Q1 và tài khoản Super Admin đang hoạt động.');

  const shipper = await findOrCreate(User, { email: shipperEmail }, {
    fullName: 'Shipper Demo Vận Hành', phone: '0930000471', passwordHash: '123456',
    branchId: branch._id, role: USER_ROLES.SHIPPER
  });
  if (shipper.role !== USER_ROLES.SHIPPER || !shipper.isActive || String(shipper.branchId) !== branch.id) {
    throw new Error('Tài khoản shipper mẫu đang tồn tại với quyền hoặc chi nhánh khác.');
  }
  const category = await findOrCreate(Category, { slug: 'thiet-bi-nghiem-thu' }, { name: 'Thiết bị nghiệm thu' });
  const product = await findOrCreate(Product, { slug: 'thiet-bi-test-van-hanh' }, {
    name: '[Demo] Thiết bị test vận hành', brand: 'TechOne', categoryId: category._id,
    isSerialManaged: false, skus: [{ sku: 'DEMO-VAN-HANH-001', price: 1000000, isSerialManaged: false }]
  });
  const sku = product.skus.find((entry) => entry.sku === 'DEMO-VAN-HANH-001');
  if (!sku) throw new Error('Sản phẩm mẫu hiện tại thiếu SKU DEMO-VAN-HANH-001.');

  // Start with four units available. One additional unit is already held by the COD sample.
  await BranchInventory.updateOne(
    { branchId: branch._id, productSkuId: sku._id },
    { $setOnInsert: { productId: product._id, quantity: 4 } },
    { upsert: true, runValidators: true }
  );
  const order = await findOrCreate(Order, { orderCode }, {
    branchId: branch._id,
    orderType: ORDER_TYPES.B2C_ONLINE,
    fulfillmentMethod: FULFILLMENT_METHODS.DELIVERY,
    orderStatus: ORDER_STATUS.READY_FOR_SHIPPING,
    paymentMethod: PAYMENT_METHODS.CASH,
    customerInfo: { fullName: 'Khách Demo Vận Hành', phone: '0930000472', address: 'Địa chỉ mẫu tại Quận 1' },
    items: [{ productId: product._id, productSkuId: sku._id, productName: product.name, sku: sku.sku, quantity: 1, unitPrice: 1000000, subtotal: 1000000 }],
    totalAmount: 1000000
  });
  const delivery = await Delivery.findOne({ orderId: order._id }) ||
    await DeliveryService.assign({ orderId: order.id, shipperId: shipper.id }, { ...admin, id: String(admin._id) });

  const now = Date.now();
  const eligibility = {
    status: 'ACTIVE', discountType: 'FIXED',
    startsAt: new Date(now - 60000), endsAt: new Date(now + 30 * 86400000),
    branchIds: [branch._id], skuIds: [sku._id], channels: ['ONLINE', 'POS']
  };
  const coupon = await findOrCreate(Promotion, { code: couponCode }, {
    ...eligibility, trigger: 'CODE', name: '[Demo] Giảm 100.000 đồng', discountValue: 100000, maxUses: 5
  });
  const campaign = await findOrCreate(Promotion, { trigger: 'AUTOMATIC', name: campaignName, skuIds: sku._id }, {
    ...eligibility, discountValue: 50000
  });
  console.log(`Database: ${mongoose.connection.name}`);
  console.log(`Đơn ${order.orderCode}, vận đơn ${delivery.trackingCode}, trạng thái ${delivery.status}`);
  console.log(`Shipper: ${shipper.email}. Sản phẩm: ${sku.sku}. Mã: ${coupon.code}. Chương trình: ${campaign.name}.`);
}

const uri = process.env.MONGODB_URI;
if (!/^mongodb:\/\/(localhost|127\.0\.0\.1):\d+\/[^?]+/.test(uri || '')) {
  throw new Error('Lệnh này cần MONGODB_URI trỏ đến database thử nghiệm trên máy cục bộ.');
}
try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await seedOperations();
} finally {
  await mongoose.disconnect();
}
