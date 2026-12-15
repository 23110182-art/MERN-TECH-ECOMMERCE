# Kiến Trúc Dữ Liệu (ERD 24 Thực Thể) & Chiến Lược Tái Cấu Trúc Dữ Liệu Mẫu (Seed Architecture)

> Tài liệu này đóng vai trò **Bản thiết kế chuẩn hóa dữ liệu (Data Integrity Contract)** cho toàn hệ thống TechOne Omnichannel Retail (MERN Stack), phục vụ đồng thời 2 mục tiêu:
> 1. Làm cơ sở ràng buộc kỹ thuật cho bộ máy tái cấu trúc dữ liệu mẫu (Seed Engine) và kiểm thử tự động CI.
> 2. Cung cấp sơ đồ ERD và bộ quy tắc toàn vẹn dữ liệu đưa trực tiếp vào Báo cáo đồ án.

---

## 1. Phân Tích Vấn Đề Của Bộ Seed Hiện Tại

Hiện tại dữ liệu mẫu đang được dồn vào 2 file lớn là `code/server/src/scripts/seed.js` (~2.090 dòng, 80 KB) và `code/server/src/scripts/seedExpansion.js` (~103 KB) theo kiểu **đắp vá qua nhiều giai đoạn (patch-on-patch)**, dẫn tới 4 hạn chế cốt lõi:

1. **Ngược chiều dòng chảy nghiệp vụ**: `BranchInventory` và `Serial` được chèn trực tiếp trong `seed.js`, trong khi `PurchaseOrder` và `Vendor` lại được chèn sau trong `seedExpansion.js`, làm đứt gãy liên kết giữa hàng nhập kho tổng và tồn kho thực tế.
2. **Dữ liệu giao dịch bị phân mảnh ở 2 nơi**: `Order`, `PosShift`, `StockTransfer`, `InterBranchSettlement` bị tạo rải rác ở cả `seed.js` lẫn `seedExpansion.js`, rất dễ phát sinh đụng độ mã hoặc lệch tổng kết ca (như lỗi CI từng gặp ở `SHF-20261109-Q1`).
3. **Thiếu kiểm định chéo toàn bộ 24 collection**: Hiện chỉ kiểm tra 2 ràng buộc (`PosShift` tiền mặt và `WarrantyTicket` vs `Serial`), chưa khóa chéo `BranchInventory` ↔ `Serial`, `Vendor.currentDebt` ↔ `PurchaseOrder`, `StockTransfer` ↔ `Serial(TRANSIT)`, `Order` chéo chi nhánh ↔ `InterBranchSettlement`.
4. **Quy mô mạng lưới chưa đủ phong phú cho điều phối địa lý**: Mới có 3 điểm (`BR-HQ`, `BR-Q1`, `BR-TDUC`), cần mở rộng chuẩn thành **5 kho** (`BR-HQ` + 4 showroom: Quận 1, Thủ Đức, Tân Bình ở TP.HCM và Cầu Giấy ở Hà Nội) để trình diễn tốt định vị khoảng cách, lọc vùng miền, điều phối đơn Online và luân chuyển tồn kho.

---

## 2. Sơ Đồ Thực Thể – Liên Kết (ERD) Toàn Bộ 24 Collection

Hệ thống gồm **24 Mongoose Models**, được phân thành **5 Miền Nghiệp Vụ** liên kết chặt với nhau:

| Miền nghiệp vụ | Số lượng | Danh sách Model (Collection) |
| :--- | :---: | :--- |
| **1. Tổ chức, Phân quyền & Phiên** | 3 | `Branch`, `User`, `Session` |
| **2. Danh mục & Tồn kho định danh** | 4 | `Category`, `Product` *(nhúng `skus[]`)*, `BranchInventory`, `Serial` |
| **3. Chuỗi cung ứng & Điều vận kho** | 6 | `Vendor`, `PurchaseOrder`, `StockTransfer`, `TransferRequest`, `Stocktake`, `RmaOutbound` |
| **4. Bán hàng, Ca thu ngân & Tài chính** | 6 | `Cart`, `PosShift`, `Order`, `InterBranchSettlement`, `BranchExpense`, `ApprovalRequest` |
| **5. Hậu mãi, Nhân sự & Kiểm toán** | 5 | `WarrantyTicket`, `Complaint`, `OrderReview`, `WorkSchedule`, `AuditLog` |

### 2.1. ERD Miền Cốt Lõi: Tổ Chức, Danh Mục, Kho & Chuỗi Cung Ứng (13 thực thể)

```mermaid
erDiagram
    BRANCH ||--o{ USER : "quan_ly_nhan_su (branchId)"
    USER ||--o{ SESSION : "phien_dang_nhap (userId)"
    CATEGORY ||--o{ CATEGORY : "danh_muc_cha (parentId)"
    CATEGORY ||--o{ PRODUCT : "phan_loai (categoryId)"

    BRANCH ||--o{ BRANCH_INVENTORY : "ton_kho_tai (branchId)"
    PRODUCT ||--o{ BRANCH_INVENTORY : "ton_theo_sku (productId, productSkuId)"
    BRANCH ||--o{ SERIAL : "luu_tru_tai (branchId)"
    PRODUCT ||--o{ SERIAL : "dinh_danh_may (productId, productSkuId)"

    VENDOR ||--o{ PURCHASE_ORDER : "cung_cap (vendorId)"
    BRANCH ||--o{ PURCHASE_ORDER : "kho_nhan_hq (warehouseBranchId)"
    USER ||--o{ PURCHASE_ORDER : "tao_phieu (createdBy)"

    BRANCH ||--o{ STOCK_TRANSFER : "xuat_tu (sourceBranchId)"
    BRANCH ||--o{ STOCK_TRANSFER : "nhap_den (destinationBranchId)"
    USER ||--o{ STOCK_TRANSFER : "thuc_hien (createdById, receivedById)"

    BRANCH ||--o{ TRANSFER_REQUEST : "xin_cap_hang (requestingBranchId, sourceBranchId)"
    STOCK_TRANSFER ||--o| TRANSFER_REQUEST : "sinh_phieu_chuyen (linkedTransferId)"

    BRANCH ||--o{ STOCKTAKE : "kiem_ke_tai (branchId)"
    BRANCH ||--o{ RMA_OUTBOUND : "xuat_tra_loi (branchId)"
```

### 2.2. ERD Miền Giao Dịch: Bán Hàng, Dòng Tiền, Hậu Mãi & Kiểm Toán (11 thực thể + liên kết lõi)

```mermaid
erDiagram
    USER ||--o| CART : "gio_hang (userId)"
    BRANCH ||--o{ POS_SHIFT : "mo_ca_tai (branchId)"
    USER ||--o{ POS_SHIFT : "thu_ngan (cashierId)"

    BRANCH ||--o{ ORDER : "chi_nhanh_xu_ly (branchId)"
    USER ||--o{ ORDER : "khach_hang (customerId)"
    USER ||--o{ ORDER : "nhan_vien_ban (staffId)"
    POS_SHIFT ||--o{ ORDER : "thuoc_ca_pos (shiftId)"
    ORDER ||--o{ SERIAL : "serial_da_ban (orderId)"

    ORDER ||--o{ INTER_BRANCH_SETTLEMENT : "bu_tru_cheo (orderId)"
    BRANCH ||--o{ INTER_BRANCH_SETTLEMENT : "giu_tien_va_xuat_ho (sourceBranchId, fulfillingBranchId)"

    BRANCH ||--o{ BRANCH_EXPENSE : "chi_phi_opex (branchId)"
    BRANCH ||--o{ APPROVAL_REQUEST : "phe_duyet_tai (branchId)"
    USER ||--o{ APPROVAL_REQUEST : "nguoi_gui_va_duyet (requestedBy, reviewedBy)"

    ORDER ||--o| ORDER_REVIEW : "danh_gia (orderId)"
    BRANCH ||--o{ WARRANTY_TICKET : "tiep_nhan_bh (branchId)"
    POS_SHIFT ||--o{ WARRANTY_TICKET : "thu_phi_sua_chua (handover.shiftId)"

    BRANCH ||--o{ COMPLAINT : "khieu_nai_tai (branchId)"
    ORDER ||--o{ COMPLAINT : "lien_quan_don (orderId)"
    WARRANTY_TICKET ||--o{ COMPLAINT : "lien_quan_bh (warrantyTicketId)"

    BRANCH ||--o{ WORK_SCHEDULE : "lich_ca_tuan (branchId)"
    USER ||--o{ WORK_SCHEDULE : "nhan_vien_truc (staffId)"

    USER ||--o{ AUDIT_LOG : "nguoi_thao_tac (actor.userId)"
    BRANCH ||--o{ AUDIT_LOG : "tai_chi_nhanh (actor.branchId)"
```

---

## 3. Hợp Đồng 12 Quy Tắc Toàn Vẹn Dữ Liệu (Cross-Collection Invariants)

Mọi bộ dữ liệu mẫu sau khi chạy `seedDatabase()` **bắt buộc phải vượt qua 100%** 12 kiểm định tự động trong `verifySeedIntegrity.js`:

| Mã | Tên quy tắc toàn vẹn | Công thức / Điều kiện khóa chặt |
| :--- | :--- | :--- |
| **INV-01** | **Khớp tồn kho & Serial khả dụng** | Với mọi SKU có `isSerialManaged = true` tại mọi chi nhánh: `BranchInventory.quantity === Serial.count({ branchId, productSkuId, status: 'IN_STOCK' })`. |
| **INV-02** | **Khớp Serial đang vận chuyển** | Tổng số Serial trong mọi phiếu `StockTransfer` có `status = 'IN_TRANSIT'` phải có đúng `Serial.status === 'TRANSIT'` và tồn tại trong collection `Serial`. |
| **INV-03** | **Khớp Serial đã bán với Đơn hàng** | Mọi Serial trong `Order.items[].serialsAssigned` của đơn đã xuất (`PROCESSING`/`SHIPPING`/`COMPLETED`) phải tồn tại, gắn đúng `Serial.orderId === Order._id`, và có `status` là `'SOLD'` hoặc `'WARRANTY'`. |
| **INV-04** | **Khớp công nợ Nhà cung cấp** | Với mọi `Vendor`: `Vendor.outstandingDebt === sum(PO.receivedTotalAmount - PO.paidAmount)` trên tất cả `PurchaseOrder` chưa hủy thuộc NCC đó (`totalPurchased - totalPaid === outstandingDebt`). |
| **INV-05** | **Khớp công thức quỹ két Ca POS** | Với mọi `PosShift`: `expectedEndingBalance === openingBalance + cashSales + cashInTotal - cashRefunds - cashOutTotal - sum(cashDrops)`. |
| **INV-06** | **Khớp doanh thu tiền mặt Ca POS với Đơn hàng** | Với mọi `PosShift`: `PosShift.cashSales` và số đơn trong ca phải khớp đúng tổng các đơn `POS_STORE` (`paymentMethod = 'CASH'`) gắn `shiftId` đó (đảm bảo không bị dính đơn thừa vào ca đã chốt). |
| **INV-07** | **Khớp Bảo hành đang mở & Trạng thái Serial** | Mọi `WarrantyTicket` có `status ∉ ['RETURNED', 'CANCELLED']` phải có `Serial.status === 'WARRANTY'`. |
| **INV-08** | **Khớp Đối soát liên chi nhánh** | Mọi `InterBranchSettlement` phải trỏ tới `Order` hợp lệ, thỏa công thức `totalPayableToBranch === cogsAmount + fulfillmentFee` (hoặc theo loại bù trừ), và có ít nhất 1 phiếu `PENDING_CLEARING`, 1 phiếu `SETTLED`, 1 phiếu `isFlagged = true`. |
| **INV-09** | **Khớp Yêu cầu phê duyệt với Đối tượng gốc** | Mọi `ApprovalRequest` phải có `targetId` trỏ tới bản ghi thật trong `Order`, `PosShift` hoặc `BranchExpense` tương ứng với `targetModel`. |
| **INV-10** | **Khớp Đánh giá với Đơn hoàn tất** | Mọi `OrderReview` phải trỏ tới `Order` có `orderStatus === 'COMPLETED'` và đúng `customerId`, `branchId`, `staffId`. |
| **INV-11** | **Khớp Lịch sử 30 ngày cho Báo cáo & BI** | Có đủ dữ liệu `Order` hoàn tất rải đều trong 30 ngày gần nhất ở cả 4 showroom bán lẻ để `AdminAnalyticsPage` (P&L), `BranchAnalyticsPage`, `DemandForecast` đều có số liệu khác 0 và không âm vô lý. |
| **INV-12** | **Đủ kịch bản Cảnh báo & Vận hành cho mọi Role** | Phủ đủ các trạng thái demo: (a) SKU dưới Min tại showroom đủ hàng HQ & hết hàng HQ; (b) lô Serial tồn >40 ngày cho *Luân chuyển tồn chậm*; (c) PO quá hạn thanh toán; (d) Ca POS đang mở tại Q1 & ca lệch quỹ chưa xử lý; (e) Đơn Online `PENDING` chờ điều phối; (f) Khiếu nại trễ SLA; (g) Log `FAILURE`/`CRITICAL` hôm nay cho KPI Nhật ký. |

---

## 4. Chiến Lược Tái Cấu Trúc Kiến Trúc Seed 6 Tầng (Core-First ➔ Full Coverage)

Thay vì 2 file khổng lồ rời rạc, thư mục `code/server/src/scripts/seed/` sẽ được tổ chức thành **6 module chuyên biệt** chạy tuần tự theo đúng dòng chảy thực tế của hàng hóa và dòng tiền:

```text
code/server/src/scripts/
├── seed.js                        # Entry point (giữ nguyên export seedDatabase() cho CLI & CI)
└── seed/
    ├── 01-master.seed.js          # Tầng 1 (Cốt lõi): 5 Chi nhánh (HQ + 4 Showroom), Users (17 tài khoản / 4 roles), 10 Categories, 26 Products/SKUs, 4 Vendors
    ├── 02-supply-chain.seed.js    # Tầng 2 (Cốt lõi): PO nhập Kho HQ -> sinh Serial & Inventory HQ -> Điều chuyển về 3 Showroom + Min/Max + Dead Stock >40d
    ├── 03-sales-and-cash.seed.js  # Tầng 3 (Cốt lõi): Ca POS 30 ngày (CLOSED khớp, CLOSED lệch, OPEN hôm nay) -> ~30 Đơn POS/Online -> trừ Serial SOLD -> sinh InterBranchSettlement
    ├── 04-ops-finance-hr.seed.js  # Tầng 4 (Mở rộng): BranchExpense (OPEX), ApprovalRequest (Branch & HQ), TransferRequest, Stocktake, RmaOutbound, WorkSchedule
    ├── 05-aftersales-audit.seed.js# Tầng 5 (Mở rộng): WarrantyTicket (6 mốc vòng đời), Complaint (có trễ SLA), OrderReview (5★), Cart mẫu, AuditLog (đủ mức độ hôm nay)
    └── verifySeedIntegrity.js     # Tầng 6 (Khóa ràng buộc): Tự động chạy & assert toàn bộ 12 Invariants (INV-01 → INV-12)
```

### Quy mô mạng lưới & tài khoản chuẩn (Giữ nguyên thói quen đăng nhập)
- **5 Kho / Chi nhánh (đều có cấu hình VietQR `bankInfo` và bật/tắt `requireGpsCheckIn`)**:
  1. `BR-HQ` — Kho Tổng Trung Tâm TechOne (Quận 1, TP.HCM, `isHeadquarter: true`, `isWarehouse: true`)
  2. `BR-Q1` — Chi nhánh Quận 1 - Flagship Store (`HCM`, chỉ tiêu 350 triệu/tháng)
  3. `BR-TDUC` — Chi nhánh Thủ Đức - Tech Hub (`HCM`, chỉ tiêu 250 triệu/tháng, bật GPS check-in)
  4. `BR-TBINH` — Chi nhánh Tân Bình - Cộng Hòa Center (`HCM`, chỉ tiêu 220 triệu/tháng, bật GPS check-in)
  5. `BR-HN` — Chi nhánh Hà Nội - Cầu Giấy Flagship (`HANOI`, chỉ tiêu 280 triệu/tháng — test khác vùng miền & khoảng cách địa lý)
- **Tài khoản demo (mật khẩu chung `123456`)**:
  - `SUPER_ADMIN`: `admin@techstore.com`
  - `BRANCH_MANAGER`: `manager.q1@techstore.com`, `manager.tduc@techstore.com`, `manager.tbinh@techstore.com`, `manager.hn@techstore.com`
  - `STAFF`: `staff.q1@techstore.com`, `staff2.q1@techstore.com`, `staff.tduc@techstore.com`, `staff2.tduc@techstore.com`, `staff.tbinh@techstore.com`, `staff.hn@techstore.com`, và `staff.locked@techstore.com` (`isActive: false` để test khóa tài khoản)
  - `CUSTOMER`: `customer@gmail.com` (sổ 3 địa chỉ: Thủ Đức, Quận 1, Cầu Giấy Hà Nội) + 4 khách hàng phụ (gồm 1 tài khoản địa chỉ chưa có tọa độ)
- **Danh mục, Sản phẩm & Nhà cung cấp**:
  - **10 Danh mục** (5 ngành hàng gốc + 5 danh mục con) và **26 Sản phẩm**: 25 sản phẩm đang bán (20 sản phẩm quản lý **Serial/IMEI**, 5 phụ kiện quản lý **Số lượng**, làm sạch tên biến thể, 1 SKU hết hàng toàn chuỗi, giá vốn `costPrice` ~78–82% giá bán) + **1 sản phẩm đang ẩn** (`isActive: false`).
  - **4 Nhà cung cấp**: 3 NCC đang hợp tác (`NPP-FPT` hạn 30 ngày, `NPP-DGW` hạn 15 ngày, `NPP-VNGEAR` hạn 7 ngày) + 1 NCC ngừng hợp tác (`NPP-OLD`, `isActive: false`).
- **Độ dày giao dịch**: **6 PO**, **~30 đơn hàng** rải đều 30 ngày gần nhất ➔ chạy `seedDatabase()` dưới **5 giây**, vừa đẹp biểu đồ, vừa có đủ phân trang nhiều trang.

---

## 5. Lộ Trình Thực Thi Tiếp Theo

1. **Bước 1 (Hoàn tất)**: Chốt tài liệu ERD 24 model, 12 quy tắc toàn vẹn và kiến trúc 6 tầng seed này.
2. **Bước 2 (Tiếp theo — sau khi bạn duyệt)**:
   - Xây dựng 6 module trong `code/server/src/scripts/seed/` theo đúng dòng chảy thuận chiều (nhập PO ➔ điều chuyển ➔ bán hàng/ca ➔ tài chính/hậu mãi ➔ `verifySeedIntegrity.js`).
   - Rút gọn `code/server/src/scripts/seed.js` thành file điều phối gọi tuần tự 6 module (gỡ bỏ `seedExpansion.js` cũ).
   - Cập nhật `code/server/tests/integration/seed-script.test.js` gọi kiểm định toàn bộ 12 Invariants và đảm bảo toàn bộ bộ test Jest CI pass 100%.
   - Chạy đổ dữ liệu mới lên MongoDB local để bạn kiểm thử trực tiếp trên giao diện.
