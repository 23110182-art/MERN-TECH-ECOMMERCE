import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const database = await MongoMemoryReplSet.create({
  binary: { version: process.env.MONGOMS_VERSION || '8.2.6' },
  replSet: { count: 1 }
});

// Always seed the isolated replica set created by this process.
process.env.MONGODB_URI = database.getUri('techone_demo');
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.PORT = process.env.PORT || '5000';

try {
  const { seedDatabase } = await import('./seed.js');
  await seedDatabase({ disconnect: false });
  const { Branch } = await import('../modules/branches/branch.model.js');
  const { User, USER_ROLES } = await import('../modules/users/user.model.js');
  const { Category } = await import('../modules/categories/category.model.js');
  const { Product } = await import('../modules/products/product.model.js');
  const { BranchInventory } = await import('../modules/inventory/inventory.model.js');
  const { Serial, SERIAL_STATUS } = await import('../modules/serials/serial.model.js');
  const [branch, category] = await Promise.all([
    Branch.findOne({ branchCode: 'BR-Q1' }),
    Category.create({ name: 'Thiết bị nghiệm thu', slug: 'thiet-bi-nghiem-thu' })
  ]);
  const product = await Product.create({
    name: 'Điện thoại Demo TechOne',
    brand: 'TechOne',
    slug: 'dien-thoai-demo-techone',
    categoryId: category._id,
    isSerialManaged: true,
    skus: [{ sku: 'DEMO-PHONE', price: 1000000, costPrice: 700000 }]
  });
  const inventory = { branchId: branch._id, productId: product._id, productSkuId: product.skus[0]._id };
  await Promise.all([
    User.create({
      fullName: 'Shipper Demo Q1',
      role: USER_ROLES.SHIPPER,
      branchId: branch._id,
      email: 'shipper.q1@techstore.com',
      phone: '0930000432',
      passwordHash: '123456'
    }),
    BranchInventory.create({ ...inventory, quantity: 6 }),
    Serial.create(Array.from({ length: 6 }, (_, index) => ({
      ...inventory, serialNumber: `DEMO-Q1-${index + 1}`, status: SERIAL_STATUS.IN_STOCK
    })))
  ]);
  await mongoose.disconnect();
  console.log('[Demo] SKU DEMO-PHONE có 6 máy ở Q1. Shipper mẫu: shipper.q1@techstore.com.');
  process.once('SIGINT', async () => {
    await mongoose.disconnect();
    await database.stop();
    process.exit(0);
  });
  await import('../server.js');
} catch (error) {
  await mongoose.disconnect();
  await database.stop();
  throw error;
}
