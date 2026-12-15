import mongoose from 'mongoose';
import { Branch, BRANCH_REGIONS } from '../../modules/branches/branch.model.js';
import { User, USER_ROLES } from '../../modules/users/user.model.js';
import { Category } from '../../modules/categories/category.model.js';
import { Product } from '../../modules/products/product.model.js';
import { Vendor } from '../../modules/procurement/vendor.model.js';

export async function seedMasterData() {
  console.log('📦 [Tầng 1] Seeding Master Data (Branches, Users, Categories, Products, Vendors)...');

  // 1. Branches: 1 HQ Warehouse + 4 Retail Showrooms (3 HCM + 1 Hà Nội)
  const branchHQ = await Branch.create({
    branchCode: 'BR-HQ',
    name: 'Kho Trung Tâm Trụ Sở Chính (HQ)',
    address: 'Tòa nhà TechOne Tower, 01 Lê Duẩn, Phường Bến Nghé, Quận 1, TP.HCM',
    phone: '02838226868',
    location: { type: 'Point', coordinates: [106.7009, 10.7829] },
    isHeadquarter: true,
    isWarehouse: true,
    region: BRANCH_REGIONS.HCM,
    monthlyRevenueTarget: 0,
    requireGpsCheckIn: false,
    checkInRadiusMeters: 200,
    bankInfo: {
      bankBin: '970422',
      bankName: 'MB Bank',
      accountNumber: '08889996868',
      accountName: 'CONG TY TNHH TECHONE HQ'
    },
    isActive: true
  });

  const branchQ1 = await Branch.create({
    branchCode: 'BR-Q1',
    name: 'Chi nhánh Quận 1 - Flagship Store',
    address: '123 Nguyễn Thị Minh Khai, Phường Bến Thành, Quận 1, TP.HCM',
    phone: '02839250001',
    location: { type: 'Point', coordinates: [106.6917, 10.7725] },
    isHeadquarter: false,
    isWarehouse: false,
    region: BRANCH_REGIONS.HCM,
    monthlyRevenueTarget: 350000000,
    requireGpsCheckIn: false,
    checkInRadiusMeters: 200,
    bankInfo: {
      bankBin: '970436',
      bankName: 'Vietcombank',
      accountNumber: '1029384756',
      accountName: 'TECHONE CHI NHANH QUAN 1'
    },
    isActive: true
  });

  const branchTDuc = await Branch.create({
    branchCode: 'BR-TDUC',
    name: 'Chi nhánh Thủ Đức - Tech Hub',
    address: '45 Võ Văn Ngân, Phường Linh Chiểu, TP. Thủ Đức, TP.HCM',
    phone: '02838960002',
    location: { type: 'Point', coordinates: [106.7645, 10.8512] },
    isHeadquarter: false,
    isWarehouse: false,
    region: BRANCH_REGIONS.HCM,
    monthlyRevenueTarget: 250000000,
    requireGpsCheckIn: true,
    checkInRadiusMeters: 200,
    bankInfo: {
      bankBin: '970407',
      bankName: 'Techcombank',
      accountNumber: '19038475612',
      accountName: 'TECHONE CHI NHANH THU DUC'
    },
    isActive: true
  });

  const branchTBinh = await Branch.create({
    branchCode: 'BR-TBINH',
    name: 'Chi nhánh Tân Bình - Cộng Hòa Center',
    address: '364 Cộng Hòa, Phường 13, Quận Tân Bình, TP.HCM',
    phone: '02838110003',
    location: { type: 'Point', coordinates: [106.6472, 10.8015] },
    isHeadquarter: false,
    isWarehouse: false,
    region: BRANCH_REGIONS.HCM,
    monthlyRevenueTarget: 220000000,
    requireGpsCheckIn: true,
    checkInRadiusMeters: 200,
    bankInfo: {
      bankBin: '970416',
      bankName: 'ACB',
      accountNumber: '2288991100',
      accountName: 'TECHONE CHI NHANH TAN BINH'
    },
    isActive: true
  });

  const branchHN = await Branch.create({
    branchCode: 'BR-HN',
    name: 'Chi nhánh Hà Nội - Cầu Giấy Flagship',
    address: '215 Cầu Giấy, Phường Dịch Vọng, Quận Cầu Giấy, Hà Nội',
    phone: '02437670004',
    location: { type: 'Point', coordinates: [105.7938, 21.0362] },
    isHeadquarter: false,
    isWarehouse: false,
    region: BRANCH_REGIONS.HANOI,
    monthlyRevenueTarget: 280000000,
    requireGpsCheckIn: false,
    checkInRadiusMeters: 250,
    bankInfo: {
      bankBin: '970418',
      bankName: 'BIDV',
      accountNumber: '21510008899',
      accountName: 'TECHONE CHI NHANH HA NOI'
    },
    isActive: true
  });

  const branches = {
    hq: branchHQ,
    q1: branchQ1,
    tduc: branchTDuc,
    tbinh: branchTBinh,
    hn: branchHN,
    retail: [branchQ1, branchTDuc, branchTBinh, branchHN],
    all: [branchHQ, branchQ1, branchTDuc, branchTBinh, branchHN]
  };

  // 2. Users: 1 Admin, 4 Branch Managers, 7 Staff (incl. 1 locked), 5 Customers
  const createdUsers = await User.create([
    {
      fullName: 'Nguyễn Văn Quản Trị',
      email: 'admin@techstore.com',
      phone: '0909000001',
      passwordHash: '123456',
      role: USER_ROLES.SUPER_ADMIN,
      branchId: null,
      isActive: true
    },
    {
      fullName: 'Trần Thị Trưởng Shop Q1',
      email: 'manager.q1@techstore.com',
      phone: '0909000002',
      passwordHash: '123456',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchQ1._id,
      isActive: true
    },
    {
      fullName: 'Võ Minh Trưởng Shop Thủ Đức',
      email: 'manager.tduc@techstore.com',
      phone: '0909000006',
      passwordHash: '123456',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchTDuc._id,
      isActive: true
    },
    {
      fullName: 'Đỗ Hoàng Quản Lý Tân Bình',
      email: 'manager.tbinh@techstore.com',
      phone: '0909000008',
      passwordHash: '123456',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchTBinh._id,
      isActive: true
    },
    {
      fullName: 'Bùi Lan Anh Quản Lý Hà Nội',
      email: 'manager.hn@techstore.com',
      phone: '0909000009',
      passwordHash: '123456',
      role: USER_ROLES.BRANCH_MANAGER,
      branchId: branchHN._id,
      isActive: true
    },
    {
      fullName: 'Lê Thu Ngân Q1',
      email: 'staff.q1@techstore.com',
      phone: '0909000003',
      passwordHash: '123456',
      role: USER_ROLES.STAFF,
      branchId: branchQ1._id,
      monthlyKpiTarget: 150000000,
      commissionRate: 0.8,
      isActive: true
    },
    {
      fullName: 'Nguyễn Bảo Bán Hàng Q1',
      email: 'staff2.q1@techstore.com',
      phone: '0909000007',
      passwordHash: '123456',
      role: USER_ROLES.STAFF,
      branchId: branchQ1._id,
      monthlyKpiTarget: 100000000,
      commissionRate: 0.5,
      isActive: true
    },
    {
      fullName: 'Phạm Thu Ngân Thủ Đức',
      email: 'staff.tduc@techstore.com',
      phone: '0909000004',
      passwordHash: '123456',
      role: USER_ROLES.STAFF,
      branchId: branchTDuc._id,
      monthlyKpiTarget: 120000000,
      commissionRate: 0.6,
      isActive: true
    },
    {
      fullName: 'Trương Quốc Bảo Thủ Đức',
      email: 'staff2.tduc@techstore.com',
      phone: '0909000010',
      passwordHash: '123456',
      role: USER_ROLES.STAFF,
      branchId: branchTDuc._id,
      monthlyKpiTarget: 100000000,
      commissionRate: 0.5,
      isActive: true
    },
    {
      fullName: 'Lý Thảo Vy Tân Bình',
      email: 'staff.tbinh@techstore.com',
      phone: '0909000011',
      passwordHash: '123456',
      role: USER_ROLES.STAFF,
      branchId: branchTBinh._id,
      monthlyKpiTarget: 110000000,
      commissionRate: 0.6,
      isActive: true
    },
    {
      fullName: 'Nguyễn Đức Minh Hà Nội',
      email: 'staff.hn@techstore.com',
      phone: '0909000012',
      passwordHash: '123456',
      role: USER_ROLES.STAFF,
      branchId: branchHN._id,
      monthlyKpiTarget: 130000000,
      commissionRate: 0.7,
      isActive: true
    },
    {
      fullName: 'Đặng Minh Tạm Khóa',
      email: 'staff.locked@techstore.com',
      phone: '0909000013',
      passwordHash: '123456',
      role: USER_ROLES.STAFF,
      branchId: branchQ1._id,
      monthlyKpiTarget: 80000000,
      commissionRate: 0.5,
      isActive: false
    },
    {
      fullName: 'Hoàng Khách Hàng',
      email: 'customer@gmail.com',
      phone: '0909000005',
      passwordHash: '123456',
      role: USER_ROLES.CUSTOMER,
      branchId: null,
      address: '45 Võ Văn Ngân, Phường Linh Chiểu, TP. Thủ Đức, TP.HCM',
      addresses: [
        {
          label: 'Nhà riêng (Thủ Đức)',
          recipientName: 'Hoàng Khách Hàng',
          phone: '0909000005',
          address: '45 Võ Văn Ngân, Phường Linh Chiểu, TP. Thủ Đức, TP.HCM',
          lat: 10.8512,
          lng: 106.7645,
          isDefault: true
        },
        {
          label: 'Văn phòng (Quận 1)',
          recipientName: 'Hoàng Khách Hàng',
          phone: '0909000005',
          address: '123 Nguyễn Thị Minh Khai, Phường Bến Thành, Quận 1, TP.HCM',
          lat: 10.7725,
          lng: 106.6917,
          isDefault: false
        },
        {
          label: 'Chi nhánh đối tác (Hà Nội)',
          recipientName: 'Hoàng Khách Hàng',
          phone: '0909000005',
          address: '215 Cầu Giấy, Phường Dịch Vọng, Quận Cầu Giấy, Hà Nội',
          lat: 21.0362,
          lng: 105.7938,
          isDefault: false
        }
      ],
      isActive: true
    },
    {
      fullName: 'Lê Minh Tuấn',
      email: 'cus.q1@gmail.com',
      phone: '0911000001',
      passwordHash: '123456',
      role: USER_ROLES.CUSTOMER,
      branchId: null,
      address: '88 Pasteur, Phường Bến Nghé, Quận 1, TP.HCM',
      addresses: [
        {
          label: 'Chung cư Quận 1',
          recipientName: 'Lê Minh Tuấn',
          phone: '0911000001',
          address: '88 Pasteur, Phường Bến Nghé, Quận 1, TP.HCM',
          lat: 10.7769,
          lng: 106.6989,
          isDefault: true
        }
      ],
      isActive: true
    },
    {
      fullName: 'Phạm Ngọc Hân',
      email: 'cus.tbinh@gmail.com',
      phone: '0911000002',
      passwordHash: '123456',
      role: USER_ROLES.CUSTOMER,
      branchId: null,
      address: '18 Hoàng Hoa Thám, Phường 12, Quận Tân Bình, TP.HCM',
      addresses: [
        {
          label: 'Nhà riêng Tân Bình',
          recipientName: 'Phạm Ngọc Hân',
          phone: '0911000002',
          address: '18 Hoàng Hoa Thám, Phường 12, Quận Tân Bình, TP.HCM',
          lat: 10.7995,
          lng: 106.6491,
          isDefault: true
        }
      ],
      isActive: true
    },
    {
      fullName: 'Nguyễn Thu Hà',
      email: 'cus.hn@gmail.com',
      phone: '0911000003',
      passwordHash: '123456',
      role: USER_ROLES.CUSTOMER,
      branchId: null,
      address: '102 Trần Duy Hưng, Phường Trung Hòa, Quận Cầu Giấy, Hà Nội',
      addresses: [
        {
          label: 'Văn phòng Cầu Giấy',
          recipientName: 'Nguyễn Thu Hà',
          phone: '0911000003',
          address: '102 Trần Duy Hưng, Phường Trung Hòa, Quận Cầu Giấy, Hà Nội',
          lat: 21.0124,
          lng: 105.7991,
          isDefault: true
        }
      ],
      isActive: true
    },
    {
      fullName: 'Trần Văn Bình (Chưa định vị)',
      email: 'cus.nogeo@gmail.com',
      phone: '0911000004',
      passwordHash: '123456',
      role: USER_ROLES.CUSTOMER,
      branchId: null,
      address: 'Khu dân cư mới Bình Chánh, TP.HCM',
      addresses: [
        {
          label: 'Nhà riêng',
          recipientName: 'Trần Văn Bình',
          phone: '0911000004',
          address: 'Khu dân cư mới Bình Chánh, TP.HCM',
          lat: null,
          lng: null,
          isDefault: true
        }
      ],
      isActive: true
    }
  ]);

  const userByEmail = Object.fromEntries(createdUsers.map((u) => [u.email, u]));
  const users = {
    admin: userByEmail['admin@techstore.com'],
    managerQ1: userByEmail['manager.q1@techstore.com'],
    managerTDuc: userByEmail['manager.tduc@techstore.com'],
    managerTBinh: userByEmail['manager.tbinh@techstore.com'],
    managerHN: userByEmail['manager.hn@techstore.com'],
    staffQ1: userByEmail['staff.q1@techstore.com'],
    staff2Q1: userByEmail['staff2.q1@techstore.com'],
    staffTDuc: userByEmail['staff.tduc@techstore.com'],
    staff2TDuc: userByEmail['staff2.tduc@techstore.com'],
    staffTBinh: userByEmail['staff.tbinh@techstore.com'],
    staffHN: userByEmail['staff.hn@techstore.com'],
    staffLocked: userByEmail['staff.locked@techstore.com'],
    customer: userByEmail['customer@gmail.com'],
    cusQ1: userByEmail['cus.q1@gmail.com'],
    cusTBinh: userByEmail['cus.tbinh@gmail.com'],
    cusHN: userByEmail['cus.hn@gmail.com'],
    cusNoGeo: userByEmail['cus.nogeo@gmail.com'],
    all: createdUsers
  };

  // 3. Categories (5 root + 5 child = 10 categories)
  const catLaptop = await Category.create({
    name: 'Laptop & MacBook',
    slug: 'laptop',
    parentId: null,
    attributeKeys: ['cpu', 'ram', 'vga', 'screen_size', 'storage'],
    isActive: true
  });
  const catLaptopGaming = await Category.create({
    name: 'Laptop Gaming',
    slug: 'laptop-gaming',
    parentId: catLaptop._id,
    attributeKeys: ['cpu', 'ram', 'vga', 'refresh_rate', 'screen_size', 'storage'],
    isActive: true
  });
  const catLaptopOffice = await Category.create({
    name: 'Laptop Văn Phòng & Doanh Nhân',
    slug: 'laptop-van-phong',
    parentId: catLaptop._id,
    attributeKeys: ['cpu', 'ram', 'screen_size', 'storage', 'weight'],
    isActive: true
  });

  const catPhoneTablet = await Category.create({
    name: 'Điện thoại & Tablet',
    slug: 'dien-thoai-tablet',
    parentId: null,
    attributeKeys: ['screen_size', 'storage', 'ram', 'camera', 'chipset'],
    isActive: true
  });
  const catIphone = await Category.create({
    name: 'iPhone (Apple)',
    slug: 'iphone',
    parentId: catPhoneTablet._id,
    attributeKeys: ['screen_size', 'storage', 'color', 'chipset'],
    isActive: true
  });
  const catAndroid = await Category.create({
    name: 'Điện thoại Android',
    slug: 'dien-thoai-android',
    parentId: catPhoneTablet._id,
    attributeKeys: ['screen_size', 'storage', 'ram', 'chipset', 'camera'],
    isActive: true
  });
  const catTablet = await Category.create({
    name: 'Máy tính bảng (Tablet)',
    slug: 'tablet',
    parentId: catPhoneTablet._id,
    attributeKeys: ['screen_size', 'storage', 'chipset', 'connectivity'],
    isActive: true
  });

  const catMonitors = await Category.create({
    name: 'Màn hình máy tính',
    slug: 'man-hinh',
    parentId: null,
    attributeKeys: ['screen_size', 'resolution', 'panel_type', 'refresh_rate'],
    isActive: true
  });

  const catAudio = await Category.create({
    name: 'Thiết bị Âm thanh',
    slug: 'am-thanh',
    parentId: null,
    attributeKeys: ['audio_type', 'connection_type', 'battery_life', 'anc'],
    isActive: true
  });

  const catGamingGear = await Category.create({
    name: 'Bàn phím & Chuột Gaming',
    slug: 'phu-kien',
    parentId: null,
    attributeKeys: ['connection_type', 'dpi', 'switch_type', 'led_rgb'],
    isActive: true
  });

  const categories = {
    catLaptop,
    catLaptopGaming,
    catLaptopOffice,
    catPhoneTablet,
    catIphone,
    catAndroid,
    catTablet,
    catMonitors,
    catAudio,
    catGamingGear
  };

  // 4. Products (25 active: 20 serial-managed + 5 non-serial accessories, plus 1 discontinued hidden product)
  const oid = () => new mongoose.Types.ObjectId();
  const productsData = [
    // NHÓM 1: LAPTOP & MACBOOK (5 SP đang bán + 1 SP ẩn)
    {
      name: 'Apple MacBook Pro 16 inch M3 Max (2024)',
      slug: 'macbook-pro-16-m3-max',
      brand: 'Apple',
      categoryId: catLaptopOffice._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Đỉnh cao sức mạnh đồ họa chuyên nghiệp với chip Apple M3 Max, màn hình Liquid Retina XDR 120Hz.',
      images: ['https://images.unsplash.com/photo-1517336714731-489689fd1ca8'],
      attributes: [
        { key: 'cpu', value: 'Apple M3 Max 16-Core' },
        { key: 'ram', value: '36GB Unified' },
        { key: 'vga', value: '40-Core GPU' },
        { key: 'screen_size', value: '16.2 inch Liquid Retina XDR' },
        { key: 'storage', value: '1TB SSD' }
      ],
      options: [
        { name: 'Dung lượng RAM', displayType: 'button', values: ['36GB', '48GB'] },
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Silver', 'Space Black'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'MBP16-M3MAX-36GB-SLV',
          price: 89990000,
          salePrice: 86990000,
          images: ['https://images.unsplash.com/photo-1517336714731-489689fd1ca8'],
          optionValues: [
            { optionName: 'Dung lượng RAM', value: '36GB' },
            { optionName: 'Màu sắc', value: 'Silver' }
          ],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'MBP16-M3MAX-48GB-BLK',
          price: 102990000,
          salePrice: 99990000,
          images: ['https://images.unsplash.com/photo-1629654297299-c8506221ca97'],
          optionValues: [
            { optionName: 'Dung lượng RAM', value: '48GB' },
            { optionName: 'Màu sắc', value: 'Space Black' }
          ],
          isActive: true
        }
      ]
    },
    {
      name: 'Laptop ASUS ROG Strix G16 (2024)',
      slug: 'laptop-asus-rog-strix-g16',
      brand: 'ASUS',
      categoryId: catLaptopGaming._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Chiến binh gaming cấu hình đỉnh cao trang bị Intel Core i7-13650HX và card đồ họa RTX 4060 8GB.',
      images: ['https://images.unsplash.com/photo-1593642632823-8f785ba67e45'],
      attributes: [
        { key: 'cpu', value: 'Intel Core i7-13650HX' },
        { key: 'ram', value: '16GB DDR5' },
        { key: 'vga', value: 'NVIDIA GeForce RTX 4060 8GB' },
        { key: 'screen_size', value: '16.0 inch' },
        { key: 'refresh_rate', value: '165Hz' },
        { key: 'storage', value: '512GB SSD NVMe' }
      ],
      options: [
        { name: 'Dung lượng RAM', displayType: 'button', values: ['16GB', '32GB'] },
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Eclipse Gray'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'ROG-G16-16GB-GRY',
          price: 36990000,
          salePrice: 34990000,
          images: ['https://images.unsplash.com/photo-1593642632823-8f785ba67e45'],
          optionValues: [
            { optionName: 'Dung lượng RAM', value: '16GB' },
            { optionName: 'Màu sắc', value: 'Eclipse Gray' }
          ],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'ROG-G16-32GB-GRY',
          price: 41990000,
          salePrice: 39990000,
          images: ['https://images.unsplash.com/photo-1593642632823-8f785ba67e45'],
          optionValues: [
            { optionName: 'Dung lượng RAM', value: '32GB' },
            { optionName: 'Màu sắc', value: 'Eclipse Gray' }
          ],
          isActive: true
        }
      ]
    },
    {
      name: 'Laptop Dell XPS 13 9340 Intel Core Ultra 7',
      slug: 'laptop-dell-xps-13-9340',
      brand: 'Dell',
      categoryId: catLaptopOffice._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Thiết kế nhôm nguyên khối tương lai siêu nhẹ 1.19kg, bàn phím vô cực và vi xử lý Intel Core Ultra AI.',
      images: ['https://images.unsplash.com/photo-1588872657578-7efd1f1555ed'],
      attributes: [
        { key: 'cpu', value: 'Intel Core Ultra 7 155H' },
        { key: 'ram', value: '16GB LPDDR5x' },
        { key: 'screen_size', value: '13.4 inch FHD+ InfinityEdge' },
        { key: 'storage', value: '512GB SSD PCIe 4.0' },
        { key: 'weight', value: '1.19 kg' }
      ],
      options: [
        { name: 'Dung lượng RAM', displayType: 'button', values: ['16GB', '32GB'] },
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Platinum', 'Graphite'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'DELL-XPS13-16GB-PLT',
          price: 45990000,
          salePrice: 43990000,
          images: ['https://images.unsplash.com/photo-1588872657578-7efd1f1555ed'],
          optionValues: [
            { optionName: 'Dung lượng RAM', value: '16GB' },
            { optionName: 'Màu sắc', value: 'Platinum' }
          ],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'DELL-XPS13-32GB-GRA',
          price: 52990000,
          salePrice: 49990000,
          images: ['https://images.unsplash.com/photo-1588872657578-7efd1f1555ed'],
          optionValues: [
            { optionName: 'Dung lượng RAM', value: '32GB' },
            { optionName: 'Màu sắc', value: 'Graphite' }
          ],
          isActive: true
        }
      ]
    },
    {
      name: 'Laptop Lenovo ThinkPad X1 Carbon Gen 12',
      slug: 'lenovo-thinkpad-x1-carbon-gen-12',
      brand: 'Lenovo',
      categoryId: catLaptopOffice._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Chuẩn mực laptop doanh nhân toàn cầu với độ bền chuẩn quân sự MIL-STD 810H và bàn phím gõ êm ái.',
      images: ['https://images.unsplash.com/photo-1541807084-5c52b6b3adef'],
      attributes: [
        { key: 'cpu', value: 'Intel Core Ultra 7 155U' },
        { key: 'ram', value: '32GB LPDDR5x' },
        { key: 'screen_size', value: '14.0 inch 2.8K OLED 120Hz' },
        { key: 'storage', value: '1TB SSD' },
        { key: 'weight', value: '1.09 kg' }
      ],
      options: [
        { name: 'Cấu hình', displayType: 'button', values: ['32GB/1TB'] },
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Deep Black'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'THINKPAD-X1-32GB-BLK',
          price: 56990000,
          salePrice: 53990000,
          images: ['https://images.unsplash.com/photo-1541807084-5c52b6b3adef'],
          optionValues: [
            { optionName: 'Cấu hình', value: '32GB/1TB' },
            { optionName: 'Màu sắc', value: 'Deep Black' }
          ],
          isActive: true
        }
      ]
    },
    {
      name: 'Laptop Acer Predator Helios 16 Gaming',
      slug: 'laptop-acer-predator-helios-16',
      brand: 'Acer',
      categoryId: catLaptopGaming._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Quái thú tản nhiệt kim loại lỏng với card đồ họa RTX 4070/4080 sẵn sàng cân mọi tựa game AAA.',
      images: ['https://images.unsplash.com/photo-1603302576837-37561b2e2302'],
      attributes: [
        { key: 'cpu', value: 'Intel Core i9-14900HX' },
        { key: 'ram', value: '16GB DDR5' },
        { key: 'vga', value: 'NVIDIA GeForce RTX 4070 8GB' },
        { key: 'screen_size', value: '16.0 inch WQXGA 240Hz' },
        { key: 'storage', value: '1TB SSD' }
      ],
      options: [
        { name: 'Card đồ họa', displayType: 'button', values: ['RTX 4070', 'RTX 4080'] },
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Abyssal Black'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'PREDATOR-H16-4070-BLK',
          price: 49990000,
          salePrice: 46990000,
          images: ['https://images.unsplash.com/photo-1603302576837-37561b2e2302'],
          optionValues: [
            { optionName: 'Card đồ họa', value: 'RTX 4070' },
            { optionName: 'Màu sắc', value: 'Abyssal Black' }
          ],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'PREDATOR-H16-4080-BLK',
          price: 59990000,
          salePrice: 56990000,
          images: ['https://images.unsplash.com/photo-1603302576837-37561b2e2302'],
          optionValues: [
            { optionName: 'Card đồ họa', value: 'RTX 4080' },
            { optionName: 'Màu sắc', value: 'Abyssal Black' }
          ],
          isActive: true
        }
      ]
    },

    // NHÓM 2: SMARTPHONE & TABLET (6 SP)
    {
      name: 'Điện thoại Apple iPhone 16 Pro Max',
      slug: 'iphone-16-pro-max',
      brand: 'Apple',
      categoryId: catIphone._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Siêu phẩm công nghệ đột phá với chip A18 Pro, nút điều khiển camera chuyên biệt và khung viền Titan Desert.',
      images: ['https://images.unsplash.com/photo-1695048133142-1a20484d2569'],
      attributes: [
        { key: 'chipset', value: 'Apple A18 Pro 3nm' },
        { key: 'screen_size', value: '6.9 inch Super Retina XDR 120Hz' },
        { key: 'camera', value: '48MP Fusion + 48MP Ultra-wide + 12MP Tele 5x' },
        { key: 'storage', value: '256GB' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Titan Sa Mạc', 'Titan Tự Nhiên'] },
        { name: 'Bộ nhớ trong', displayType: 'button', values: ['256GB'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'IP16PM-256GB-DESERT',
          price: 34990000,
          salePrice: 33490000,
          images: ['https://images.unsplash.com/photo-1695048133142-1a20484d2569'],
          optionValues: [
            { optionName: 'Màu sắc', value: 'Titan Sa Mạc' },
            { optionName: 'Bộ nhớ trong', value: '256GB' }
          ],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'IP16PM-256GB-NAT',
          price: 34990000,
          salePrice: 33490000,
          images: ['https://images.unsplash.com/photo-1695048133142-1a20484d2569'],
          optionValues: [
            { optionName: 'Màu sắc', value: 'Titan Tự Nhiên' },
            { optionName: 'Bộ nhớ trong', value: '256GB' }
          ],
          isActive: true
        }
      ]
    },
    {
      name: 'Điện thoại Apple iPhone 15',
      slug: 'iphone-15',
      brand: 'Apple',
      categoryId: catIphone._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Dynamic Island thời thượng, camera chính 48MP và cổng kết nối USB-C tiện dụng.',
      images: ['https://images.unsplash.com/photo-1592750475338-74b7b21085ab'],
      attributes: [
        { key: 'chipset', value: 'Apple A16 Bionic' },
        { key: 'screen_size', value: '6.1 inch Super Retina XDR' },
        { key: 'camera', value: '48MP + 12MP' },
        { key: 'storage', value: '128GB' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Xanh Dương Pastel', 'Hồng Pastel'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'IP15-128GB-BLU',
          price: 19990000,
          salePrice: 18490000,
          images: ['https://images.unsplash.com/photo-1592750475338-74b7b21085ab'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Xanh Dương Pastel' }],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'IP15-128GB-PNK',
          price: 19990000,
          salePrice: 18490000,
          images: ['https://images.unsplash.com/photo-1592750475338-74b7b21085ab'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Hồng Pastel' }],
          isActive: true
        }
      ]
    },
    {
      name: 'Điện thoại Samsung Galaxy S24 Ultra 5G',
      slug: 'samsung-galaxy-s24-ultra',
      brand: 'Samsung',
      categoryId: catAndroid._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Quyền năng Galaxy AI đỉnh cao, bút S-Pen tích hợp và camera cảm biến 200MP siêu zoom.',
      images: ['https://images.unsplash.com/photo-1610945265064-0e34e5519bbf'],
      attributes: [
        { key: 'chipset', value: 'Snapdragon 8 Gen 3 for Galaxy' },
        { key: 'screen_size', value: '6.8 inch Dynamic AMOLED 2X 120Hz' },
        { key: 'camera', value: '200MP + 50MP + 12MP + 10MP' },
        { key: 'storage', value: '256GB' },
        { key: 'ram', value: '12GB' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Titan Gray', 'Titan Black'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'SS-S24U-256GB-GRY',
          price: 31990000,
          salePrice: 27990000,
          images: ['https://images.unsplash.com/photo-1610945265064-0e34e5519bbf'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Titan Gray' }],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'SS-S24U-256GB-BLK',
          price: 31990000,
          salePrice: 27990000,
          images: ['https://images.unsplash.com/photo-1610945265064-0e34e5519bbf'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Titan Black' }],
          isActive: true
        }
      ]
    },
    {
      name: 'Điện thoại Gập Samsung Galaxy Z Fold6 5G',
      slug: 'samsung-galaxy-z-fold6',
      brand: 'Samsung',
      categoryId: catAndroid._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Kiệt tác màn hình gập mỏng nhẹ nhất dòng Fold, tối ưu hóa đa nhiệm mạnh mẽ cùng Galaxy AI.',
      images: ['https://images.unsplash.com/photo-1580910051074-3eb694886505'],
      attributes: [
        { key: 'chipset', value: 'Snapdragon 8 Gen 3' },
        { key: 'screen_size', value: '7.6 inch Foldable Dynamic AMOLED 2X' },
        { key: 'storage', value: '256GB' },
        { key: 'ram', value: '12GB' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Silver Shadow'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'SS-ZFOLD6-256GB-SLV',
          price: 43990000,
          salePrice: 40990000,
          images: ['https://images.unsplash.com/photo-1580910051074-3eb694886505'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Silver Shadow' }],
          isActive: true
        }
      ]
    },
    {
      name: 'Điện thoại Xiaomi 14 Ultra 5G (Ống Kính Leica)',
      slug: 'xiaomi-14-ultra-5g',
      brand: 'Xiaomi',
      categoryId: catAndroid._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Chuyên gia nhiếp ảnh di động với cụm 4 camera Leica 50MP cảm biến 1-inch và sạc siêu nhanh 90W.',
      images: ['https://images.unsplash.com/photo-1511707171634-5f897ff02aa9'],
      attributes: [
        { key: 'chipset', value: 'Snapdragon 8 Gen 3' },
        { key: 'screen_size', value: '6.73 inch LTPO AMOLED 120Hz' },
        { key: 'camera', value: 'Quad Leica 50MP OIS' },
        { key: 'storage', value: '512GB' },
        { key: 'ram', value: '16GB' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Black Vegan Leather'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'MI14U-512GB-BLK',
          price: 32990000,
          salePrice: 29990000,
          images: ['https://images.unsplash.com/photo-1511707171634-5f897ff02aa9'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Black Vegan Leather' }],
          isActive: true
        }
      ]
    },
    {
      name: 'Máy tính bảng Apple iPad Pro 11 inch M4 (2024)',
      slug: 'ipad-pro-11-m4-2024',
      brand: 'Apple',
      categoryId: catTablet._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Mỏng chỉ 5.3mm với màn hình Ultra Retina XDR Tandem OLED đột phá và sức mạnh vô song của chip M4.',
      images: ['https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0'],
      attributes: [
        { key: 'chipset', value: 'Apple M4 9-Core' },
        { key: 'screen_size', value: '11.0 inch Ultra Retina XDR OLED 120Hz' },
        { key: 'storage', value: '256GB' },
        { key: 'connectivity', value: 'Wi-Fi 6E' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Space Black'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'IPAD-M4-11-256-BLK',
          price: 28990000,
          salePrice: 27490000,
          images: ['https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Space Black' }],
          isActive: true
        }
      ]
    },

    // NHÓM 3: MÀN HÌNH MÁY TÍNH (4 SP)
    {
      name: 'Màn hình Gaming LG UltraGear 27 inch OLED 240Hz 0.03ms',
      slug: 'man-hinh-lg-ultragear-27gr95qe-oled',
      brand: 'LG',
      categoryId: catMonitors._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Màn hình OLED đầu tiên trên thế giới tần số quét 240Hz và tốc độ phản hồi siêu tốc 0.03ms GtG.',
      images: ['https://images.unsplash.com/photo-1527443224154-c4a3942d3acf'],
      attributes: [
        { key: 'screen_size', value: '27.0 inch' },
        { key: 'resolution', value: '2K QHD (2560 x 1440)' },
        { key: 'panel_type', value: 'OLED' },
        { key: 'refresh_rate', value: '240Hz' }
      ],
      options: [],
      skus: [
        {
          _id: oid(),
          sku: 'LG-27GR95QE-OLED',
          price: 21900000,
          salePrice: 19990000,
          images: ['https://images.unsplash.com/photo-1527443224154-c4a3942d3acf'],
          optionValues: [],
          isActive: true
        }
      ]
    },
    {
      name: 'Màn hình Đồ Họa Dell UltraSharp 27 inch U2724D 2K 120Hz',
      slug: 'man-hinh-dell-ultrasharp-u2724d',
      brand: 'Dell',
      categoryId: catMonitors._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Tấm nền IPS Black độ tương phản 2000:1, chuẩn màu 98% DCI-P3 chuyên dụng cho thiết kế đồ họa.',
      images: ['https://images.unsplash.com/photo-1586210579191-33b45e38fa2c'],
      attributes: [
        { key: 'screen_size', value: '27.0 inch' },
        { key: 'resolution', value: '2K QHD (2560 x 1440)' },
        { key: 'panel_type', value: 'IPS Black' },
        { key: 'refresh_rate', value: '120Hz' }
      ],
      options: [],
      skus: [
        {
          _id: oid(),
          sku: 'DELL-U2724D-IPS',
          price: 11500000,
          salePrice: 10490000,
          images: ['https://images.unsplash.com/photo-1586210579191-33b45e38fa2c'],
          optionValues: [],
          isActive: true
        }
      ]
    },
    {
      name: 'Màn hình Cong Siêu Rộng Samsung Odyssey OLED G9 49 inch',
      slug: 'man-hinh-samsung-odyssey-oled-g9-49',
      brand: 'Samsung',
      categoryId: catMonitors._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Tỷ lệ 32:9 choáng ngợp tương đương hai màn hình 27 inch ghép lại, trang bị vi xử lý Neo Quantum Pro.',
      images: ['https://images.unsplash.com/photo-1547082299-de196ea013d6'],
      attributes: [
        { key: 'screen_size', value: '49.0 inch Cong 1800R' },
        { key: 'resolution', value: 'Dual QHD (5120 x 1440)' },
        { key: 'panel_type', value: 'QD-OLED' },
        { key: 'refresh_rate', value: '240Hz' }
      ],
      options: [],
      skus: [
        {
          _id: oid(),
          sku: 'SS-ODYSSEY-G9-OLED',
          price: 39990000,
          salePrice: 35990000,
          images: ['https://images.unsplash.com/photo-1547082299-de196ea013d6'],
          optionValues: [],
          isActive: true
        }
      ]
    },
    {
      name: 'Màn hình Gaming ASUS ROG Swift OLED PG32UCDM 32 inch 4K 240Hz',
      slug: 'man-hinh-asus-rog-swift-pg32ucdm-4k',
      brand: 'ASUS',
      categoryId: catMonitors._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Độ phân giải 4K sắc nét trên tấm nền QD-OLED thế hệ 3, tích hợp tản nhiệt buồng hơi graphene cao cấp.',
      images: ['https://images.unsplash.com/photo-1550745165-9bc0b252726f'],
      attributes: [
        { key: 'screen_size', value: '32.0 inch' },
        { key: 'resolution', value: '4K UHD (3840 x 2160)' },
        { key: 'panel_type', value: 'QD-OLED' },
        { key: 'refresh_rate', value: '240Hz' }
      ],
      options: [],
      skus: [
        {
          _id: oid(),
          sku: 'ASUS-PG32UCDM-4K',
          price: 38900000,
          salePrice: 36900000,
          images: ['https://images.unsplash.com/photo-1550745165-9bc0b252726f'],
          optionValues: [],
          isActive: true
        }
      ]
    },

    // NHÓM 4: THIẾT BỊ ÂM THANH (5 SP)
    {
      name: 'Tai nghe Chống ồn Không dây Sony WH-1000XM5',
      slug: 'tai-nghe-sony-wh-1000xm5',
      brand: 'Sony',
      categoryId: catAudio._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Công nghệ chống ồn hàng đầu ngành âm thanh với 8 micro và 2 bộ xử lý âm thanh độc quyền V1 & QN1.',
      images: ['https://images.unsplash.com/photo-1546435770-a3e426bf472b'],
      attributes: [
        { key: 'audio_type', value: 'Over-ear Chống ồn' },
        { key: 'connection_type', value: 'Bluetooth 5.2 / Cắm dây 3.5mm' },
        { key: 'battery_life', value: '30 giờ (bật ANC)' },
        { key: 'anc', value: 'Chống ồn chủ động thích ứng' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Đen Huyền Bí', 'Bạc Bạch Kim'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'SONY-WH1000XM5-BLK',
          price: 8490000,
          salePrice: 6990000,
          images: ['https://images.unsplash.com/photo-1546435770-a3e426bf472b'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Đen Huyền Bí' }],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'SONY-WH1000XM5-SLV',
          price: 8490000,
          salePrice: 6990000,
          images: ['https://images.unsplash.com/photo-1505740420928-5e560c06d30e'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Bạc Bạch Kim' }],
          isActive: true
        }
      ]
    },
    {
      name: 'Tai nghe Chụp tai Apple AirPods Max (Cổng USB-C)',
      slug: 'apple-airpods-max-usbc',
      brand: 'Apple',
      categoryId: catAudio._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Âm thanh chất lượng cao trung thực, tính năng Âm thanh không gian cá nhân hóa và cổng sạc USB-C.',
      images: ['https://images.unsplash.com/photo-1583394838336-acd977736f90'],
      attributes: [
        { key: 'audio_type', value: 'Over-ear Cao cấp' },
        { key: 'connection_type', value: 'Bluetooth 5.3 / USB-C Lossless' },
        { key: 'battery_life', value: '20 giờ' },
        { key: 'anc', value: 'Chống ồn chủ động chuẩn Apple' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Midnight', 'Starlight'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'AIRPODS-MAX-MIDNIGHT',
          price: 13990000,
          salePrice: 13190000,
          images: ['https://images.unsplash.com/photo-1583394838336-acd977736f90'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Midnight' }],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'AIRPODS-MAX-STARLIGHT',
          price: 13990000,
          salePrice: 13190000,
          images: ['https://images.unsplash.com/photo-1583394838336-acd977736f90'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Starlight' }],
          isActive: true
        }
      ]
    },
    {
      name: 'Loa Bluetooth Để Bàn Marshall Stanmore III',
      slug: 'loa-marshall-stanmore-iii',
      brand: 'Marshall',
      categoryId: catAudio._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Âm thanh stereo tràn ngập không gian với chất âm đặc trưng của huyền thoại nhạc rock Marshall.',
      images: ['https://images.unsplash.com/photo-1545454675-3531b543be5d'],
      attributes: [
        { key: 'audio_type', value: 'Loa cắm điện để bàn' },
        { key: 'connection_type', value: 'Bluetooth 5.2 / AUX 3.5mm / RCA' },
        { key: 'battery_life', value: 'Cắm điện trực tiếp 220V' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Black & Brass'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'MARSHALL-STAN3-BLK',
          price: 9990000,
          salePrice: 8990000,
          images: ['https://images.unsplash.com/photo-1545454675-3531b543be5d'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Black & Brass' }],
          isActive: true
        }
      ]
    },
    {
      name: 'Tai nghe Không dây Sennheiser Momentum 4 Wireless',
      slug: 'tai-nghe-sennheiser-momentum-4',
      brand: 'Sennheiser',
      categoryId: catAudio._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Chất âm Audiophile danh tiếng đến từ Đức kết hợp thời lượng pin kỷ lục lên tới 60 giờ liên tục.',
      images: ['https://images.unsplash.com/photo-1484704849700-f032a568e944'],
      attributes: [
        { key: 'audio_type', value: 'Over-ear Chống ồn' },
        { key: 'connection_type', value: 'Bluetooth 5.2 aptX Adaptive' },
        { key: 'battery_life', value: '60 giờ' },
        { key: 'anc', value: 'Adaptive ANC' }
      ],
      options: [],
      skus: [
        {
          _id: oid(),
          sku: 'SENN-MOMENTUM4-BLK',
          price: 9490000,
          salePrice: 7990000,
          images: ['https://images.unsplash.com/photo-1484704849700-f032a568e944'],
          optionValues: [],
          isActive: true
        }
      ]
    },
    {
      name: 'Tai nghe True Wireless Sony WF-1000XM5 Chống Ồn',
      slug: 'tai-nghe-sony-wf-1000xm5',
      brand: 'Sony',
      categoryId: catAudio._id,
      isSerialManaged: true,
      isActive: true,
      description: 'Thiết kế công thái học siêu nhỏ gọn, màng loa Dynamic Driver X tái tạo âm thanh chi tiết hoàn hảo.',
      images: ['https://images.unsplash.com/photo-1590658268037-6bf12165a8df'],
      attributes: [
        { key: 'audio_type', value: 'In-ear True Wireless' },
        { key: 'connection_type', value: 'Bluetooth 5.3 LDAC' },
        { key: 'battery_life', value: '24 giờ (kèm hộp sạc)' },
        { key: 'anc', value: 'Dual Processor ANC' }
      ],
      options: [],
      skus: [
        {
          _id: oid(),
          sku: 'SONY-WF1000XM5-BLK',
          price: 6990000,
          salePrice: 5490000,
          images: ['https://images.unsplash.com/photo-1590658268037-6bf12165a8df'],
          optionValues: [],
          isActive: true
        }
      ]
    },

    // NHÓM 5: PHỤ KIỆN & GAMING GEAR (5 SP quản lý theo số lượng: isSerialManaged: false)
    {
      name: 'Chuột Chơi Game Logitech G502 HERO High Performance',
      slug: 'chuot-logitech-g502-hero',
      brand: 'Logitech',
      categoryId: catGamingGear._id,
      isSerialManaged: false,
      isActive: true,
      description: 'Chuột chơi game hiệu năng cao trang bị cảm biến HERO 25K và hệ thống tạ tùy biến trọng lượng.',
      images: ['https://images.unsplash.com/photo-1615663245857-ac93bb7c39e7'],
      attributes: [
        { key: 'dpi', value: '25600 DPI' },
        { key: 'connection_type', value: 'Có dây (USB)' },
        { key: 'led_rgb', value: 'LIGHTSYNC RGB' }
      ],
      options: [],
      skus: [
        {
          _id: oid(),
          sku: 'LOGI-G502-HERO',
          price: 1290000,
          salePrice: 990000,
          images: ['https://images.unsplash.com/photo-1615663245857-ac93bb7c39e7'],
          optionValues: [],
          isActive: true
        }
      ]
    },
    {
      name: 'Chuột Không Dây Siêu Nhẹ Razer DeathAdder V3 Pro 63g',
      slug: 'chuot-razer-deathadder-v3-pro',
      brand: 'Razer',
      categoryId: catGamingGear._id,
      isSerialManaged: false,
      isActive: true,
      description: 'Trọng lượng siêu nhẹ chỉ 63g, cảm biến quang học Focus Pro 30K và công nghệ không dây HyperSpeed.',
      images: ['https://images.unsplash.com/photo-1626218174358-7769486c4b79'],
      attributes: [
        { key: 'dpi', value: '30000 DPI Focus Pro' },
        { key: 'connection_type', value: 'Wireless HyperSpeed / Type-C' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['White Edition', 'Black Edition'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'RAZER-DAV3-PRO-WHT',
          price: 3890000,
          salePrice: 3390000,
          images: ['https://images.unsplash.com/photo-1626218174358-7769486c4b79'],
          optionValues: [{ optionName: 'Màu sắc', value: 'White Edition' }],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'RAZER-DAV3-PRO-BLK',
          price: 3890000,
          salePrice: 3390000,
          images: ['https://images.unsplash.com/photo-1626218174358-7769486c4b79'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Black Edition' }],
          isActive: true
        }
      ]
    },
    {
      name: 'Bàn phím cơ Không dây Keychron Q1 Pro Nhôm Nguyên Khối',
      slug: 'ban-phim-co-keychron-q1-pro',
      brand: 'Keychron',
      categoryId: catGamingGear._id,
      isSerialManaged: false,
      isActive: true,
      description: 'Vỏ nhôm CNC 6063 cao cấp, kết nối Bluetooth 5.1 đa thiết bị, hotswap và hỗ trợ QMK/VIA tùy biến.',
      images: ['https://images.unsplash.com/photo-1587829741301-dc798b83add3'],
      attributes: [
        { key: 'connection_type', value: 'Bluetooth 5.1 / Type-C' },
        { key: 'switch_type', value: 'Keychron K Pro Mechanical' },
        { key: 'led_rgb', value: 'RGB Mạch Xuôi (South-facing)' }
      ],
      options: [
        { name: 'Loại Switch', displayType: 'button', values: ['Red Switch (Linear)', 'Brown Switch (Tactile)'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'KEYCHRON-Q1PRO-RED',
          price: 4890000,
          salePrice: 4490000,
          images: ['https://images.unsplash.com/photo-1587829741301-dc798b83add3'],
          optionValues: [{ optionName: 'Loại Switch', value: 'Red Switch (Linear)' }],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'KEYCHRON-Q1PRO-BRN',
          price: 4890000,
          salePrice: 4490000,
          images: ['https://images.unsplash.com/photo-1587829741301-dc798b83add3'],
          optionValues: [{ optionName: 'Loại Switch', value: 'Brown Switch (Tactile)' }],
          isActive: true
        }
      ]
    },
    {
      name: 'Bàn phím cơ Từ tính Corsair K70 MAX RGB Magnetic-Mechanical',
      slug: 'ban-phim-corsair-k70-max-rgb',
      brand: 'Corsair',
      categoryId: catGamingGear._id,
      isSerialManaged: false,
      isActive: true,
      description: 'Switch từ tính Corsair MGX có thể tùy chỉnh điểm nhận phím từ 0.4mm đến 3.6mm và tính năng Rapid Trigger.',
      images: ['https://images.unsplash.com/photo-1595225476474-87563907a212'],
      attributes: [
        { key: 'connection_type', value: 'Dây bện USB Type-C tháo rời' },
        { key: 'switch_type', value: 'Corsair MGX Magnetic Switches' },
        { key: 'led_rgb', value: 'Per-key RGB iCUE' }
      ],
      options: [],
      skus: [
        {
          _id: oid(),
          sku: 'CORSAIR-K70-MAX',
          price: 5690000,
          salePrice: 4990000,
          images: ['https://images.unsplash.com/photo-1595225476474-87563907a212'],
          optionValues: [],
          isActive: true
        }
      ]
    },
    {
      name: 'Chuột Không dây Công thái học Logitech MX Master 3S',
      slug: 'chuot-logitech-mx-master-3s',
      brand: 'Logitech',
      categoryId: catGamingGear._id,
      isSerialManaged: false,
      isActive: true,
      description: 'Biểu tượng chuột văn phòng chuyên nghiệp: Click êm ái Quiet Clicks, con lăn điện từ MagSpeed 1000 dòng/giây.',
      images: ['https://images.unsplash.com/photo-1605774337664-7a846e9cdf17'],
      attributes: [
        { key: 'dpi', value: '8000 DPI Darkfield' },
        { key: 'connection_type', value: 'Bluetooth / Logi Bolt USB' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Graphite', 'Pale Gray'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'LOGI-MX3S-GRAPHITE',
          price: 2490000,
          salePrice: 2190000,
          images: ['https://images.unsplash.com/photo-1605774337664-7a846e9cdf17'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Graphite' }],
          isActive: true
        },
        {
          _id: oid(),
          sku: 'LOGI-MX3S-PALEGRAY',
          price: 2490000,
          salePrice: 2190000,
          images: ['https://images.unsplash.com/photo-1605774337664-7a846e9cdf17'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Pale Gray' }],
          isActive: true
        }
      ]
    },

    // SẢN PHẨM #26: Ngừng kinh doanh / Đang ẩn (isActive: false)
    {
      name: 'Apple MacBook Air 13 inch M1 (Ngừng kinh doanh)',
      slug: 'macbook-air-13-m1-discontinued',
      brand: 'Apple',
      categoryId: catLaptopOffice._id,
      isSerialManaged: true,
      isActive: false,
      description: 'Phiên bản tiền nhiệm đã ngừng kinh doanh mới, lưu trữ phục vụ tra cứu bảo hành và quản trị danh mục ẩn.',
      images: ['https://images.unsplash.com/photo-1517336714731-489689fd1ca8'],
      attributes: [
        { key: 'cpu', value: 'Apple M1 8-Core' },
        { key: 'ram', value: '8GB Unified' },
        { key: 'screen_size', value: '13.3 inch Retina' },
        { key: 'storage', value: '256GB SSD' },
        { key: 'weight', value: '1.29 kg' }
      ],
      options: [
        { name: 'Màu sắc', displayType: 'color_picker', values: ['Gold'] }
      ],
      skus: [
        {
          _id: oid(),
          sku: 'MBA-M1-8-256-GLD',
          price: 18490000,
          salePrice: 18490000,
          costPrice: 14800000,
          images: ['https://images.unsplash.com/photo-1517336714731-489689fd1ca8'],
          optionValues: [{ optionName: 'Màu sắc', value: 'Gold' }],
          isActive: false
        }
      ]
    }
  ];

  for (const prod of productsData) {
    for (const sku of prod.skus || []) {
      if (sku.costPrice === undefined) {
        const sell = Number(sku.salePrice || sku.price || 0);
        sku.costPrice = Math.round((sell * 0.8) / 10000) * 10000;
      }
    }
  }

  const createdProducts = await Product.create(productsData);

  const skuIndex = new Map();
  for (const prod of createdProducts) {
    for (const sku of prod.skus || []) {
      skuIndex.set(sku.sku, {
        product: prod,
        sku,
        productId: prod._id,
        productSkuId: sku._id,
        skuCode: sku.sku,
        productName: prod.name,
        isSerialManaged: prod.isSerialManaged,
        price: sku.price,
        salePrice: sku.salePrice || sku.price,
        costPrice: sku.costPrice
      });
    }
  }

  // 5. Vendors (3 active with 30/15/7d payment terms + 1 inactive)
  const createdVendors = await Vendor.create([
    {
      vendorCode: 'NPP-FPT',
      name: 'Công ty TNHH Phân Phối Công Nghệ FPT Synnex',
      taxCode: '0101234567',
      contactName: 'Nguyễn Minh Hoàng',
      phone: '02873008888',
      email: 'sales.apple@fptsynnex.vn',
      address: 'Tòa nhà FPT Tân Thuận, Quận 7, TP.HCM',
      paymentTermDays: 30,
      totalPurchased: 0,
      totalPaid: 0,
      outstandingDebt: 0,
      notes: 'Nhà phân phối chính hãng Apple, Dell, Lenovo toàn quốc.',
      isActive: true
    },
    {
      vendorCode: 'NPP-DGW',
      name: 'Công ty Cổ Phần Thế Giới Số (Digiworld)',
      taxCode: '0302861742',
      contactName: 'Trần Thanh Thảo',
      phone: '02839290059',
      email: 'b2b@dgw.com.vn',
      address: '195-197 Nguyễn Thái Bình, Quận 1, TP.HCM',
      paymentTermDays: 15,
      totalPurchased: 0,
      totalPaid: 0,
      outstandingDebt: 0,
      notes: 'Nhà phân phối ASUS, Acer, Samsung, Xiaomi.',
      isActive: true
    },
    {
      vendorCode: 'NPP-VNGEAR',
      name: 'Công ty TNHH Thiết Bị Ngoại Vi & Âm Thanh Việt Nam',
      taxCode: '0314556677',
      contactName: 'Lê Anh Tuấn',
      phone: '02862991122',
      email: 'orders@vngear.vn',
      address: '112 Cao Thắng, Quận 3, TP.HCM',
      paymentTermDays: 7,
      totalPurchased: 0,
      totalPaid: 0,
      outstandingDebt: 0,
      notes: 'Nhà phân phối Màn hình, Âm thanh, Gaming Gear chính hãng.',
      isActive: true
    },
    {
      vendorCode: 'NPP-OLD',
      name: 'Công ty TNHH Thương Mại Thiết Bị Số Cũ (Ngừng hợp tác)',
      taxCode: '0309998887',
      contactName: 'Phạm Văn Cũ',
      phone: '02838889999',
      email: 'archive@oldvendor.vn',
      address: '88 Lý Thường Kiệt, Quận 10, TP.HCM',
      paymentTermDays: 30,
      totalPurchased: 0,
      totalPaid: 0,
      outstandingDebt: 0,
      notes: 'Đối tác cũ đã ngừng nhập hàng từ 2025.',
      isActive: false
    }
  ]);

  const vendors = {
    fpt: createdVendors[0],
    dgw: createdVendors[1],
    vngear: createdVendors[2],
    old: createdVendors[3],
    all: createdVendors
  };

  console.log(
    `✓ [Tầng 1] ${branches.all.length} chi nhánh, ${users.all.length} tài khoản, ${createdProducts.length} sản phẩm (${skuIndex.size} SKU), ${vendors.all.length} nhà cung cấp.`
  );

  return { branches, users, categories, products: createdProducts, skuIndex, vendors };
}
