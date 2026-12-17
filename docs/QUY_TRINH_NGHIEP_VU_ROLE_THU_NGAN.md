# TÀI LIỆU LUỒNG NGHIỆP VỤ CHI TIẾT — ROLE THU NGÂN (`STAFF`)

**Hệ thống:** TechOne Omnichannel Retail Platform (MERN Stack)  
**Phạm vi:** Toàn bộ 7 phân hệ vận hành của Thu ngân chi nhánh (`STAFF`)  
**Cập nhật lần cuối:** 03/12/2026

---

## Mục Lục 7 Đợt Kiểm Toán Nghiệp Vụ
1. **Chương 1 – Ca trực & Két tiền Thu ngân (`/portal/shifts` & `ShiftControlModal`)** *(Đã kiểm toán & chuẩn hóa)*
2. **Chương 2 – Web POS Bán hàng tại quầy (`/portal/pos`)** *(Đã kiểm toán & chuẩn hóa)*
3. **Chương 3 – Click & Collect, Đổi/Trả 2 chiều & Đơn hàng Chi nhánh** *(Đã kiểm toán & chuẩn hóa)*
4. **Chương 4 – Yêu cầu Phê duyệt & Thông báo 2 chiều** *(Đã kiểm toán & chuẩn hóa)*
5. **Chương 5 – Quầy Tiếp nhận & Theo dõi Bảo hành** *(Đã kiểm toán & chuẩn hóa)*
6. **Chương 6 – Lịch Ca & Chấm công GPS** *(Đã kiểm toán & chuẩn hóa)*
7. **Chương 7 – Doanh số, KPI Cá nhân & Kiểm toán chéo Seed** *(Đã kiểm toán & chuẩn hóa)*

---

## CHƯƠNG 1: CA TRỰC & KÉT TIỀN THU NGÂN (`PosShift`)

### 1.1. Sơ đồ luồng nghiệp vụ chuẩn

```mermaid
flowchart TD
    A[Đăng nhập STAFF] --> B{Đã có ca OPEN?}
    B -- Chưa --> C["Mở ca POS (openingBalance + GPS)<br/>➔ Tự động Check-in lịch ca hôm nay"]
    B -- Rồi --> D[Ca đang hoạt động - OPEN]
    C --> D
    D --> E1["Bán hàng tiền mặt POS (+cashSales)"]
    D --> E2["Hoàn tiền mặt đổi/trả (-cashRefunds)"]
    D --> E3["Thu phí sửa chữa bảo hành CASH (+cashVoucher IN)"]
    D --> E4["Phiếu Thu/Chi nội bộ<br/>• Thu IN / Chi OUT <= 500k: ghi trực tiếp<br/>• Chi OUT > 500k (STAFF): gửi Approval LARGE_CASH_OUT"]
    D --> E5["Rút nộp két an toàn giữa ca (-cashDrops)"]
    D --> F["Chốt ca (Đếm 9 mệnh giá VNĐ)<br/>Expected = Opening + CashSales + CashIn - CashRefunds - CashOut - Drops<br/>Discrepancy = Actual - Expected"]
    F --> G{Lệch quỹ?}
    G -- "Discrepancy = 0" --> H[Đóng ca CLOSED - Cân đối & In K80]
    G -- "Discrepancy ≠ 0" --> I["Đóng ca CLOSED + Giải trình >= 3 ký tự<br/>➔ Hiện cảnh báo trên Live Cash Monitor của Quản lý"]
    I --> J["Quản lý lập biên bản xử lý lệch<br/>(DEDUCT_STAFF / BRANCH_EXPENSE / FOUND_LATER / CONFIRMED)"]
```

### 1.2. Công thức kế toán & Ngưỡng kiểm soát
- **Số dư lý thuyết trong két:**
  $$\text{expectedEndingBalance} = \text{openingBalance} + \text{cashSales} + \text{cashInTotal} - \text{cashRefunds} - \text{cashOutTotal} - \sum \text{cashDrops}$$
- **Chênh lệch quỹ cuối ca:**
  $$\text{discrepancy} = \text{actualEndingBalance} - \text{expectedEndingBalance}$$
  *(Âm = thiếu tiền két; Dương = thừa tiền két).*
- **Ngưỡng phê duyệt phiếu chi nội bộ (`APPROVAL_THRESHOLDS.LARGE_CASH_OUT_VND`):** `500.000 ₫` (vượt ngưỡng, `STAFF` phải gửi yêu cầu lên `BRANCH_MANAGER` duyệt).
- **Chặn đăng xuất khi còn ca mở (`PortalLayout.jsx`):** Tài khoản `STAFF` còn ca `OPEN` sẽ nhận cảnh báo chuyển về `/portal/pos` chốt ca trước khi đăng xuất.

### 1.3. Bảng toàn bộ trường hợp kiểm soát

| Nhóm | Trường hợp | Kết quả / Mã lỗi |
| :--- | :--- | :--- |
| **Mở ca** | Mở ca mới với `openingBalance >= 0` | `201`, sinh `SHF-YYYYMMDD-XXXX`, tự động gọi `RosterService.autoCheckInTodayShift`. |
| **Mở ca** | Đã có ca `OPEN` trước đó | Trả về ca `OPEN` hiện tại (idempotent, không mở trùng). |
| **Mở ca** | `STAFF` truyền `branchId` chi nhánh khác | Bị bỏ qua, luôn ép dùng `currentUser.branchId`. |
| **Thu/Chi & Rút két** | Thu ngân khác lập phiếu / rút két hộ | `403 ACCESS_DENIED`. |
| **Thu/Chi & Rút két** | Chi `OUT` hoặc rút két `cashDrop` > số dư két hiện tại | `400 INSUFFICIENT_DRAWER_CASH`. |
| **Thu/Chi & Rút két** | `STAFF` chi `OUT` > `500.000 ₫` | `403 APPROVAL_REQUIRED` (UI tự chuyển sang gửi `LARGE_CASH_OUT`). |
| **Chốt ca** | Tổng mệnh giá tờ tiền ≠ `actualEndingBalance` | `400 DENOMINATION_MISMATCH`. |
| **Chốt ca** | Có lệch quỹ (`discrepancy !== 0`) nhưng thiếu giải trình | `400 DISCREPANCY_NOTE_REQUIRED` (yêu cầu >= 3 ký tự). |
| **Chốt ca** | Chốt thành công | Chuyển `CLOSED`, lưu `discrepancy`, mở modal in K80. |
| **Xử lý lệch** | `BRANCH_MANAGER` tự duyệt ca lệch do chính mình mở | `400 DUAL_CONTROL_VIOLATION` (bắt buộc `SUPER_ADMIN` duyệt). |
| **Xem báo cáo** | `STAFF` xem chi tiết ca của thu ngân khác | `403 FORBIDDEN`. |

### 1.4. Các lỗ hổng đã phát hiện & vá trong Đợt 1
1. **`recordCashDrop` thiếu check chủ ca và số dư két** ➔ Đã chặn `403 ACCESS_DENIED` và `400 INSUFFICIENT_DRAWER_CASH`.
2. **`recordCashVoucher` cho phép đồng nghiệp cùng chi nhánh lập phiếu hộ** ➔ Đã khóa chỉ chủ ca hoặc Quản lý/Admin.
3. **`openShift` nhận `payload.branchId` từ `STAFF`/`BRANCH_MANAGER`** ➔ Đã ép `currentUser.branchId` nếu không phải `SUPER_ADMIN`.
4. **`resolveDiscrepancy` thiếu Dual-Control** ➔ Đã chặn Quản lý tự duyệt lệch két cho ca của chính mình (`400 DUAL_CONTROL_VIOLATION`).
5. **`closeShift` không kiểm tra mệnh giá & thiếu bắt buộc `discrepancyNote` ở Backend** ➔ Đã bổ sung `DENOMINATION_MISMATCH` và `DISCREPANCY_NOTE_REQUIRED`.
6. **`getShiftHistory` populate nhầm `code` thay vì `branchCode`** ➔ Đã sửa lại chuẩn `branchCode`.

### 1.5. Dữ liệu Seed mẫu Đợt 1 (Mật khẩu chung: `123456`)

| Mã Ca | Tài khoản Thu ngân | Trạng thái | Thông số & Mục đích Test |
| :--- | :--- | :--- | :--- |
| **`SHF-TODAY-Q1-OPEN`** | `staff.q1@techstore.com` | `OPEN` | Đầu ca `2.000.000₫` + Bán TM `1.980.000₫` (`ORD-POS-Q1-SHIFT-CASH`) + Thu `500.000₫` (`VCH-IN-001`) - Chi `250.000₫` (`VCH-OUT-001`) = **`4.230.000₫`** (kèm 2 đơn VietQR/VNPAY trong ca). Dùng test bán POS, lập phiếu thu/chi, rút két, thu phí bảo hành `CASH`, và chốt ca. |
| **`SHF-20261109-Q1`** | `staff.q1@techstore.com` | `CLOSED` | Đầu ca `2.000.000₫` + Bán TM `34.990.000₫` (`ORD-POS-261020-001`) - Nộp két `30.000.000₫` = `6.990.000₫` (lệch **`0₫`**). Dùng test xem lịch sử & Accordion đơn hàng khớp 100%. |
| **`SHF-20261109-TD`** | `staff.tduc@techstore.com` | `CLOSED` | Đầu ca `1.500.000₫` + Bán TM `4.500.000₫` - Nộp két `4.000.000₫` = `2.000.000₫`; Thực tế `1.950.000₫` ➔ Lệch **`-50.000₫`** (`UNRESOLVED`). Dùng test Quản lý `manager.tduc@techstore.com` xử lý lệch két. |

---

## CHƯƠNG 2: WEB POS BÁN HÀNG TẠI QUẦY (`/portal/pos`)

### 2.1. Sơ đồ luồng nghiệp vụ chuẩn

```mermaid
flowchart TD
    A["Thu ngân quét Barcode / Chọn SKU tại /portal/pos"] --> B{"Đã mở ca POS?\n(PosShift OPEN)"}
    B -- "Chưa mở ca" --> B1["Chặn 400 SHIFT_NOT_OPEN\nBắt buộc mở ca trước khi bán"]
    B -- "Đã mở ca" --> C{"Sản phẩm có\nisSerialManaged?"}
    C -- "Có" --> D["Bắt buộc quét đủ Serial/IMEI\n(serialsAssigned.length === quantity)"]
    D --> D1["Validate Serial:\nIN_STOCK & đúng branchId"]
    C -- "Không" --> E["Bỏ qua Serial"]
    D1 --> F["Nhập Chiết khấu F8 (nếu có)\n& Thông tin Khách hàng CRM"]
    E --> F
    F --> G{"Kiểm tra hạn mức\ndiscountAmount"}
    G -- "STAFF > min(500k, 5%)" --> G1["Chặn 403 DISCOUNT_LIMIT_EXCEEDED"]
    G -- "Hợp lệ" --> H["Atomic trừ BranchInventory\n(quantity >= qty) -> chống Overselling"]
    H --> I["Tìm User theo SĐT (0/+84)\n-> Gắn customerId nếu khớp"]
    I --> J["Tạo Order (POS_STORE, COMPLETED, PAID)\n+ Cập nhật Serial SOLD + Bảo hành 12 tháng"]
    J --> K{"paymentMethod === CASH?"}
    K -- "Có" --> L["Cộng finalTotal vào\nPosShift.cashSales & expectedEndingBalance"]
    K -- "BANK_TRANSFER / VNPAY" --> M["Không cộng két tiền mặt\nXuất hóa đơn K80"]
    L --> M
```

### 2.2. Công thức & Giới hạn nghiệp vụ
- **Tổng tiền thanh toán (`finalTotal`)**:
  `finalTotal = Math.max(0, calculatedTotal - discountAmount)`
  *(Backend tự tính `calculatedTotal` từ `sku.salePrice * quantity`, tuyệt đối không tin `totalAmount` từ Client).*
- **Hạn mức chiết khấu Thu ngân (`STAFF`)**:
  `maxStaffDiscount = Math.min(500.000₫, Math.floor(calculatedTotal * 0.05))`
  *(Vượt hạn mức sẽ trả `403 DISCOUNT_LIMIT_EXCEEDED`; Quản lý/Admin được giảm đến `calculatedTotal`).*
- **Đồng bộ két tiền ca trực**: Khi `paymentMethod === 'CASH'`, `PosShiftService.recordCashSale` cộng chính xác `finalTotal` (sau chiết khấu) vào `cashSales` và `expectedEndingBalance`.

### 2.3. Bảng trường hợp & ràng buộc nghiệp vụ

| Nhóm nghiệp vụ | Trường hợp kiểm tra | Kết quả / Ràng buộc hệ thống |
| :--- | :--- | :--- |
| **Ca trực & Chi nhánh** | `STAFF` bán hàng khi chưa mở ca tại chi nhánh | `400 SHIFT_NOT_OPEN` (trừ trường hợp hệ thống nội bộ bypass `skipShiftRecord`). |
| **Ca trực & Chi nhánh** | `STAFF` gửi `branchId` chi nhánh khác | Backend ép `branchId = currentUser.branchId`. |
| **Tồn kho & Race Condition** | Tồn kho khả dụng < `quantity` hoặc 2 giao dịch tranh chấp | `409 OUT_OF_STOCK` (Atomic `$gte` update trên `BranchInventory`). |
| **Quản lý Serial/IMEI** | Thiếu/thừa Serial cho SKU `isSerialManaged: true` | `400 SERIAL_COUNT_MISMATCH`. |
| **Quản lý Serial/IMEI** | Serial thuộc chi nhánh khác hoặc đã `SOLD`/`RESERVED` | `400` từ chối; chỉ chấp nhận `IN_STOCK` đúng chi nhánh. |
| **Chiết khấu tại quầy** | `discountAmount < 0` hoặc `> calculatedTotal` | `400 INVALID_DISCOUNT`. |
| **Chiết khấu tại quầy** | `STAFF` nhập `discountAmount > min(500k, 5%)` | `403 DISCOUNT_LIMIT_EXCEEDED`. |
| **Khách hàng CRM** | Nhập SĐT khớp khách hàng đã có tài khoản (`0...` hoặc `+84...`) | Tự động gắn `Order.customerId` để tích lũy lịch sử mua & tra cứu. |
| **Thanh toán** | `CASH` vs `BANK_TRANSFER` (VietQR) vs `VNPAY` | Đều hoàn tất `COMPLETED` / `PAID`; chỉ `CASH` cộng vào `PosShift.cashSales`. |

### 2.4. Các lỗ hổng đã phát hiện & vá trong Đợt 2
1. **Chiết khấu POS (`[F8]`) bị bỏ qua ở Backend** (`orderAdapter.js` không gửi, `posCheckoutSchema` & `OrderService.createPosOrder` không nhận/trừ) dẫn đến `Order.totalAmount` và `PosShift.cashSales` thu dư so với bill K80 và tạo lệch âm két ảo ➔ **Đã vá**: bổ sung `Order.discountAmount`, validation hạn mức `STAFF` (`min(500k, 5%)` -> `403 DISCOUNT_LIMIT_EXCEEDED`), tính `finalTotal`, đồng bộ `recordCashSale(..., finalTotal)` và gửi `discountAmount` từ `toPosCheckoutPayload`.
2. **`OrderService.createPosOrder` gán cứng `customerId: null`** dù SĐT khách khớp tài khoản CRM có sẵn ➔ **Đã vá**: chuẩn hóa SĐT qua `OrderService.buildPhoneVariants` và tự động liên kết `customerId`.
3. **Seed `ORD-POS-TD-OK01` & `ORD-POS-TD-RET01` thiếu Serial thật** cho `iphone-16-pro-max` (`isSerialManaged: true`) ➔ **Đã vá**: tạo 4 `Serial` thật (`TD-IP16-SOLD-01..03` trạng thái `SOLD` và `TD-IP16-RET-01` trạng thái `IN_STOCK`) và gắn vào 2 đơn trên.

### 2.5. Dữ liệu Seed mẫu Đợt 2

| Đối tượng Seed | Định danh / Mã | Trạng thái & Mục đích Test |
| :--- | :--- | :--- |
| **Serial dự phòng Q1** | `IP16PM-Q1-TEST-01`, `IP16PM-Q1-TEST-02`, `IP16PM-Q1-TEST-03` | `IN_STOCK` tại `BR-Q1` — dùng quét bán mới trên `/portal/pos` (kèm test chiết khấu `[F8]`). |
| **Đơn POS TM trong ca Q1** | `ORD-POS-Q1-SHIFT-CASH` | `COMPLETED` / `PAID` (`CASH`, `1.980.000₫`) thuộc ca `SHF-TODAY-Q1-OPEN`. |
| **Đơn POS QR trong ca Q1** | `ORD-POS-Q1-SHIFT-QR` (`IP16PM-Q1-SOLD-QR01`) | `COMPLETED` / `PAID` (`BANK_TRANSFER`), có Serial `SOLD` thuộc ca `SHF-TODAY-Q1-OPEN`. |
| **Đơn POS Thủ Đức + Serial** | `ORD-POS-TD-OK01`, `ORD-POS-TD-RET01` | Đã gắn `TD-IP16-SOLD-01..03` (`SOLD`) và `TD-IP16-RET-01` (`IN_STOCK`). |

---

## CHƯƠNG 3: CLICK & COLLECT, ĐỔI/TRẢ 2 CHIỀU & ĐƠN HÀNG CHI NHÁNH

### 3.1. Sơ đồ luồng nghiệp vụ chuẩn

```mermaid
flowchart TD
    subgraph CC["1. Luồng Click & Collect (Đặt Online -> Nhận tại quầy)"]
        C1["Đơn B2C CLICK_COLLECT\n(PENDING / PROCESSING)"] --> C2["Đóng gói: PATCH /:id/dispatch\nSerial -> RESERVED (chưa kích hoạt BH)"]
        C2 --> C3{"Khách đổi SKU\ntrước khi nhận?"}
        C3 -- "Có" --> C4["PATCH /:id/exchange-sku\nValidate Serial mới + Trừ kho Atomic -> Hoàn kho/Serial cũ"]
        C3 -- "Không" --> C5["Bàn giao tại POS: PATCH /:id/complete"]
        C4 --> C5
        C5 --> C6{"Kiểm tra Ca POS OPEN\n+ Đủ Serial + netDelta"}
        C6 -- "STAFF hoàn > 5tr" --> C7["Chặn 403 APPROVAL_REQUIRED"]
        C6 -- "Hợp lệ" --> C8["Serial -> SOLD + Bảo hành 12 tháng\nCộng/trừ netDelta vào PosShift (CASH)"]
    end

    subgraph RTN["2. Luồng Trả hàng & Đổi/Trả 2 vế (POST /:id/return & /:id/pos-exchange)"]
        R1["Đơn COMPLETED / PARTIALLY_RETURNED"] --> R2["Validate: Chi nhánh + Ca OPEN (nếu CASH)\n+ Số lượng/Serial trả + Pre-flight Vế 2 (newItems)"]
        R2 --> R3["Tính hoàn tiền theo tỷ lệ giảm giá\n& chặn trần <= totalAmount - refundedAmount"]
        R3 --> R4{"STAFF hoàn ròng\n> 5.000.000₫?"}
        R4 -- "Có" --> R5["POST /pos-exchange -> 202 approvalPending\n(POST /return -> 403 APPROVAL_REQUIRED)"]
        R4 -- "Không" --> R6["GOOD: +Kho & Serial IN_STOCK\nDEFECTIVE: Không +kho & Serial DEFECTIVE"]
        R6 --> R7["Nếu có newItems -> tạo đơn POS mới\nHạch toán netDelta vào PosShift (CASH)"]
    end
```

### 3.2. Công thức & Giới hạn nghiệp vụ
- **Hoàn tiền trên đơn có chiết khấu (`discountAmount > 0`)**:
  `totalRefundAmount = Math.min(Math.round(rawSubtotalRefund * (grossItemsTotal - orderDiscount) / grossItemsTotal), order.totalAmount - order.refundedAmount)`
  *(Đảm bảo tổng tiền hoàn không bao giờ vượt quá số tiền khách thực trả).*
- **Hạch toán chênh lệch 2 chiều (`netDelta`)**:
  - **Click & Collect**: `netDelta = order.totalAmount - (wasPaidOnline ? previousTotal : 0)`
  - **Đổi/Trả POS 2 vế**: `netDelta = newOrderTotal - totalRefundAmount`
  - Chỉ khi `paymentMethod === 'CASH'` và `netDelta !== 0`, hệ thống mới cộng (`recordCashSale`) hoặc trừ (`recordCashRefund`) đúng `|netDelta|` vào ca POS.
- **Ngưỡng phê duyệt Thu ngân**: Nếu `STAFF` thực hiện hoàn ròng > `5.000.000₫` (`HIGH_VALUE_RETURN_VND`), `pos-exchange` tự tạo `ApprovalRequest` (`202`), còn `return` / `completeOrder` trả `403 APPROVAL_REQUIRED`.

### 3.3. Bảng trường hợp & ràng buộc nghiệp vụ

| Nghiệp vụ | Trường hợp kiểm tra | Kết quả / Ràng buộc hệ thống |
| :--- | :--- | :--- |
| **Đóng gói (`dispatch`)** | Gọi `dispatchOrder` trên đơn đã `COMPLETED` / `CANCELLED` | `400 INVALID_ORDER_STATUS` (chỉ nhận `PENDING` hoặc `PROCESSING`). |
| **Bàn giao (`complete`)** | Thiếu Serial cho sản phẩm `isSerialManaged` | `400 SERIAL_COUNT_MISMATCH`. |
| **Bàn giao (`complete`)** | Quét Serial thuộc chi nhánh khác hoặc không `IN_STOCK` | `400 CROSS_BRANCH_ACCESS_DENIED` / `INVALID_SERIAL_STATUS`. |
| **Bàn giao (`complete`)** | `STAFF` sửa giỏ đơn `PAID` gây hoàn chênh lệch > `5.000.000₫` | `403 APPROVAL_REQUIRED` (chặn trước khi sửa tồn kho). |
| **Đổi SKU (`exchange-sku`)** | `STAFF` chi nhánh khác hoặc đơn đã `COMPLETED`/`RETURNED` | `403 CROSS_BRANCH_ACCESS_DENIED` / `400 INVALID_ORDER_STATUS`. |
| **Đổi SKU (`exchange-sku`)** | `newSerialNumber` sai hoặc hết tồn kho SKU mới | Reject trước khi đụng vào tồn kho/Serial cũ (Zero corruption). |
| **Trả hàng (`return`)** | Hoàn `CASH` khi chi nhánh chưa mở ca POS | `400 SHIFT_NOT_OPEN`. |
| **Đổi/Trả (`pos-exchange`)** | Vế 2 (`newItems`) thiếu Serial hoặc hết tồn kho | Pre-flight reject ngay trước khi chạy Vế 1 (đơn gốc giữ nguyên `COMPLETED`). |
| **Hủy đơn / Hủy hóa đơn** | `STAFF` gọi `PATCH /:id/cancel` | `403` (Thu ngân phải gửi yêu cầu `VOID_POS_ORDER` từ `BranchOrdersPage`). |

### 3.4. Các lỗ hổng đã phát hiện & vá trong Đợt 3
1. **`completeOrder` thiếu kiểm tra `s.branchId` & thiếu ép đủ Serial**: Đã kiểm tra trùng Serial + `s.branchId === order.branchId` và bắt buộc mọi SKU `isSerialManaged !== false` phải có đủ Serial trước khi chốt `COMPLETED`.
2. **`exchangeSku` thiếu cách ly chi nhánh & có thể làm lệch kho khi `newSerialNumber` lỗi**: Đã bổ sung `CROSS_BRANCH_ACCESS_DENIED`, chặn `RETURNED`/`PARTIALLY_RETURNED`, validate `newSerialNumber` + trừ kho atomic SKU mới trước khi hoàn kho/Serial cũ.
3. **`processReturn` / `processPosExchange` hoàn lố tiền chiết khấu, cho hoàn `CASH` ngoài ca, check chi nhánh sau khi tạo Approval & không pre-flight `newItems`**: Đã chuẩn hóa hoàn tiền theo tỷ lệ giảm giá + chặn trần `totalAmount`, bắt buộc `SHIFT_NOT_OPEN` khi hoàn `CASH`, kiểm tra cross-branch/status trước khi tạo `ApprovalRequest`, và pre-flight toàn bộ `newItems` trước khi chạy Vế 1.
4. **`completeOrder` cho `STAFF` hoàn chênh lệch > 5tr không cần duyệt**: Đã chặn `403 APPROVAL_REQUIRED` trước khi gọi `applyCounterItemEdits`.
5. **`dispatchOrder` không kiểm tra trạng thái đơn**: Đã khóa chỉ cho phép `PENDING` hoặc `PROCESSING`.

### 3.5. Dữ liệu Seed mẫu Đợt 3

| Mã Đơn Seed | Trạng thái & Thanh toán | Mục đích Test |
| :--- | :--- | :--- |
| **`ORD-B2C-Q1-PICKUP`** | `PROCESSING`, `CASH`/`PENDING` | Đóng gói gán Serial ➔ Bàn giao C&C thu tiền tại quầy. |
| **`ORD-B2C-Q1-PICKUP-PAID`** | `READY_FOR_PICKUP`, `VNPAY`/`PAID` | Bàn giao nhanh đơn không Serial đã trả Online. |
| **`ORD-B2C-Q1-CC-PAID-SR`** | `READY_FOR_PICKUP`, `VNPAY`/`PAID`, `IP16PM-Q1-CC-RESV01` | Bàn giao kích hoạt bảo hành hoặc sửa giỏ trên Tab POS. |
| **`ORD-POS-Q1-PARTIAL-RET`** | `PARTIALLY_RETURNED` (đã trả 1/2) | Test trả tiếp phần còn lại để đơn chuyển `RETURNED`. |
| **`ORD-POS-Q1-SHIFT-QR`** | `COMPLETED`, `BANK_TRANSFER`, `IP16PM-Q1-SOLD-QR01` | Test Đổi/Trả > 5tr kích hoạt `202 approvalPending`. |
| **`ORD-POS-Q1-DISCOUNT-01`** | `COMPLETED`, `discountAmount: 200.000₫` | Test trả hàng đơn có chiết khấu không bị hoàn lố. |

---

## CHƯƠNG 4: YÊU CẦU PHÊ DUYỆT & THÔNG BÁO 2 CHIỀU

### 4.1. Sơ đồ luồng nghiệp vụ chuẩn

```mermaid
flowchart TD
    A["Thu ngân thực hiện thao tác vượt ngưỡng:\nHoàn > 5tr | Chi két > 1tr | Hủy đơn POS"] --> B["POST /api/v1/approvals\n(hoặc 202 tự động từ POS Exchange)"]
    B --> C["Validate đối tượng, chi nhánh,\nquyền ca trực & chống trùng PENDING (409)"]
    C --> D["Tạo ApprovalRequest (PENDING)\n& ghi AuditLog"]
    D --> E["Chuông Quản lý (MANAGER_PENDING)\npoll 15s (lọc cấp BRANCH_MANAGER)"]
    E --> F{"Quản lý quyết định\ntại /portal/manager/approvals"}
    F -- "Duyệt (PATCH /:id/approve)" --> G["Tự động thực thi nghiệp vụ đích\n(Hoàn hàng / Phiếu chi / Hủy đơn POS)\n& cập nhật APPROVED"]
    F -- "Từ chối (PATCH /:id/reject)" --> H["Cập nhật REJECTED + reviewNote\nGiữ nguyên trạng thái chứng từ gốc"]
    G --> I["Chuông Thu ngân (STAFF_DECISIONS)\nhiện kết quả duyệt trong 24h gần nhất"]
    H --> I
```

### 4.2. Ngưỡng & Phân cấp Phê duyệt

| Loại yêu cầu (`type`) | Ngưỡng kích hoạt | Cấp duyệt (`approvalLevel`) | Tự động thực thi khi Duyệt |
| :--- | :--- | :--- | :--- |
| **`HIGH_VALUE_RETURN`** | Hoàn ròng > `5.000.000₫` | `BRANCH_MANAGER` | `OrderReturnService.processReturn` / `processPosExchange` (`bypassApproval: true`) |
| **`LARGE_CASH_OUT`** | Chi két `OUT` > `1.000.000₫` | `BRANCH_MANAGER` | `PosShiftService.recordCashVoucher` (`bypassApproval: true`) |
| **`VOID_POS_ORDER`** | Hủy hóa đơn POS `COMPLETED` | `BRANCH_MANAGER` | `OrderService.voidCompletedPosOrder` (`bypassApproval: true`) |
| **`EXECUTIVE_EXPENSE`** | Chi phí OPEX > `5.000.000₫` *(chỉ Quản lý/Admin)* | `EXECUTIVE` (`SUPER_ADMIN`) | Cập nhật `BranchExpense.status = APPROVED` |
| **`EXECUTIVE_HIGH_REFUND`** | Hoàn tiền cấp điều hành > `20.000.000₫` | `EXECUTIVE` (`SUPER_ADMIN`) | `OrderReturnService.processReturn` / `processPosExchange` |

### 4.3. Bảng trường hợp & ràng buộc nghiệp vụ

| Tình huống | Kết quả / Ràng buộc hệ thống |
| :--- | :--- |
| Tạo trùng yêu cầu `PENDING` trên cùng `(targetId, type)` | `409 DUPLICATE_PENDING_APPROVAL`. |
| `STAFF` gửi `LARGE_CASH_OUT` vào ca trực của đồng nghiệp | `403 ACCESS_DENIED`. |
| `STAFF` gửi `EXECUTIVE_EXPENSE` | `403 FORBIDDEN`. |
| `HIGH_VALUE_RETURN` gửi `quantity > remainingQty` | `400 RETURN_QUANTITY_EXCEEDED`. |
| `STAFF` gọi `GET /api/v1/approvals` | Chỉ thấy các yêu cầu do chính mình gửi (`requestedBy.userId`). |
| `STAFF` gọi `GET /api/v1/approvals/alerts` | Trả về `mode: 'STAFF_DECISIONS'` (các yêu cầu đã `APPROVED`/`REJECTED` trong 24h gần nhất). |
| `BRANCH_MANAGER` gọi `GET /api/v1/approvals/alerts` | Trả về `mode: 'MANAGER_PENDING'` (chỉ đếm cấp `BRANCH_MANAGER` thuộc chi nhánh mình). |
| `STAFF` gọi `PATCH /:id/approve` hoặc `/:id/reject` | `403 FORBIDDEN`. |

### 4.4. Các điểm đã phát hiện & vá trong Đợt 4
1. **`LARGE_CASH_OUT` thiếu check chủ ca cho `STAFF`**: Đã chặn `403 ACCESS_DENIED` nếu `shift.cashierId !== currentUser.id`.
2. **`EXECUTIVE_EXPENSE` thiếu check quyền & chi nhánh**: Đã chặn `STAFF` (`403 FORBIDDEN`) và kiểm tra `expense.branchId` với `BRANCH_MANAGER`.
3. **`HIGH_VALUE_RETURN` chưa chuẩn hóa chiết khấu & `remainingQty`**: Đã validate `qtyToReturn <= remainingQty` (`400 RETURN_QUANTITY_EXCEEDED`) và tính `estimatedAmount` theo tỷ lệ `discountAmount` + chặn trần `totalAmount - refundedAmount`.
4. **`getAlerts` của `BRANCH_MANAGER` đếm nhầm yêu cầu cấp `EXECUTIVE` & `ApprovalAlertBell.jsx` thiếu label/copy cho `STAFF`**: Đã lọc `approvalLevel: BRANCH_MANAGER` cho Quản lý chi nhánh và bổ sung label + câu chữ riêng cho mode `STAFF_DECISIONS`.

### 4.5. Dữ liệu Seed mẫu Đợt 4

| Mã Yêu cầu | Trạng thái & Loại | Mục đích Test |
| :--- | :--- | :--- |
| **`APR-STF-Q1-OK01`** | `APPROVED` (`LARGE_CASH_OUT` `1.200.000₫`, 30p trước) | Hiện badge phản hồi **Đã duyệt** trên Chuông của `staff.q1@techstore.com`. |
| **`APR-STF-Q1-REJ02`** | `REJECTED` (`VOID_POS_ORDER`, 30p trước) | Hiện badge phản hồi **Từ chối** kèm `reviewNote` trên Chuông Thu ngân Q1. |
| **`APR-BM-Q1-001`** | `PENDING` (`LARGE_CASH_OUT` `2.500.000₫`) | Test Quản lý Q1 duyệt/từ chối 1 chạm trên `/portal/manager/approvals`. |
| **`APR-HQ-EXEC-001`** | `PENDING` (`EXECUTIVE_EXPENSE`) | Test phân cấp `SUPER_ADMIN` & xác minh không làm lệch badge chuông của `BRANCH_MANAGER`. |

---

## CHƯƠNG 5: QUẦY TIẾP NHẬN & THEO DÕI BẢO HÀNH

### 5.1. Sơ đồ luồng nghiệp vụ chuẩn

```mermaid
stateDiagram-v2
    [*] --> RECEIVED: Tiếp nhận tại quầy (POST /warranty)\nSerial -> WARRANTY | Online -> INVESTIGATING
    RECEIVED --> CANCELLED: Khách rút máy sớm (0₫)\nSerial -> SOLD
    RECEIVED --> DIAGNOSING: Chuyển Kỹ thuật / TTBH\n(PATCH /:id/start-diagnosis)
    DIAGNOSING --> CANCELLED: Khách rút máy sớm (0₫)
    DIAGNOSING --> REPAIRING: Chẩn đoán miễn phí (isUnderWarranty=true)\n(Chặn STAFF nếu hết hạn BH!)
    DIAGNOSING --> QUOTATION_PENDING: Chẩn đoán có phí\n(Chờ khách duyệt)
    QUOTATION_PENDING --> REPAIRING: Khách đồng ý báo giá
    QUOTATION_PENDING --> REPAIR_REJECTED: Khách từ chối báo giá (ép 0₫)
    REPAIRING --> READY_FOR_PICKUP: Sửa xong về quầy\n(PATCH /:id/complete)
    READY_FOR_PICKUP --> RETURNED: Bàn giao & Thu phí (CASH -> PosShift IN)\nSerial -> SOLD | Online -> RESOLVED
    REPAIR_REJECTED --> RETURNED: Bàn giao nguyên trạng (0₫)\nSerial -> SOLD | Online -> RESOLVED
```

### 5.2. Bảng trường hợp & ràng buộc nghiệp vụ

| Nhóm nghiệp vụ | Trường hợp kiểm tra | Kết quả / Ràng buộc hệ thống |
| :--- | :--- | :--- |
| **Tiếp nhận (`createTicket`)** | Serial chưa bán (`IN_STOCK`) hoặc đang có phiếu chưa đóng | `400 SERIAL_NOT_SOLD` / `400 ACTIVE_WARRANTY_TICKET_EXISTS`. |
| **Tiếp nhận (`createTicket`)** | Khách đã gửi yêu cầu Online (`WARRANTY_REQUEST` `OPEN`) | Tự động liên kết `sourceComplaintId` & chuyển sang `INVESTIGATING` (hỗ trợ xuyên chi nhánh). |
| **Chẩn đoán (`diagnose`)** | Thiết bị hết hạn BH nhưng `STAFF` chọn `isUnderWarranty: true` (0₫) | `403 WARRANTY_EXPIRED_OVERRIDE_FORBIDDEN` (chỉ `BRANCH_MANAGER` / `SUPER_ADMIN` duyệt ngoại lệ). |
| **Báo giá (`approve`)** | Khách từ chối sửa (`approved: false`) | Chuyển `REPAIR_REJECTED`, khóa cứng `finalAmount = 0₫` khi bàn giao. |
| **Bàn giao (`handover`)** | Có phí sửa chữa (`finalAmount > 0`) và thu `CASH` | Bắt buộc có Ca POS `OPEN` (`400 POS_SHIFT_REQUIRED`) & tự lập phiếu thu `IN` vào `PosShift`. |
| **Rút máy (`cancel`)** | Khách rút máy ở `RECEIVED` / `DIAGNOSING` | Chuyển `CANCELLED` (`0₫`), khôi phục Serial về `SOLD`, đóng `Complaint` liên kết. |

### 5.3. Điểm đã vá trong Đợt 5
- Chuẩn hóa tra cứu `User` theo SĐT trong `createTicket` bằng `OrderService.buildPhoneVariants(phone)` để tự động gắn `customerId` cho cả định dạng `0...` và `+84...`.

### 5.4. Dữ liệu Seed mẫu Đợt 5 (`BR-Q1`)

| Mã Serial / Phiếu | Trạng thái | Mục đích Test |
| :--- | :--- | :--- |
| **`WAR-MON-SOLD-Q1`** | `SOLD` (Màn hình Dell) | Test tạo mới phiếu bảo hành loại màn hình tại quầy. |
| **`WAR-ONLINE-IP16-Q1`** (`CMP-Q1-WAR-ONLINE-01`) | `OPEN` ở Hàng chờ Online | Test tiếp nhận từ Tab Yêu cầu Online hoặc Dismiss yêu cầu. |
| **`WAR-EXPIRED-IP16-Q1`** | Hết hạn BH (`DIAGNOSING`) | Test chặn `STAFF` duyệt miễn phí `0₫`. |
| **`WAR-PAID-MBP-Q1`** | `READY_FOR_PICKUP` (Có phí) | Test bàn giao thu `CASH` tự động ghi Phiếu thu `IN` vào ca POS. |
| **`WAR-REJECT-IP16-Q1`** | `REPAIR_REJECTED` | Test bàn giao hoàn trả nguyên trạng `0₫`. |

---

## CHƯƠNG 6: LỊCH CA & CHẤM CÔNG GPS

### 6.1. Sơ đồ luồng nghiệp vụ chuẩn

```mermaid
flowchart TD
    A["Quản lý xếp ca tuần (POST /roster)\nSáng / Chiều / Tối / Ca gãy"] --> B["Thu ngân xem lịch ca & đồng nghiệp\n(GET /roster & GET /roster/colleagues)"]
    B --> C{"Thao tác của Thu ngân"}
    C -- "Chấm công (Check-in)\nhoặc Mở ca POS (autoCheckIn)" --> D["Kiểm tra chủ ca (403)\n+ đúng ngày hôm nay VN (400 CHECKIN_WRONG_DATE)"]
    D --> E{"Chi nhánh bật\nrequireGpsCheckIn?"}
    E -- "Có" --> F["Tính khoảng cách Haversine\nVượt bán kính -> 400 GPS_OUT_OF_RANGE"]
    E -- "Không" --> G["Ghi nhận CHECKED_IN / LATE (> 10 phút)"]
    F --> G
    G --> H["Kết ca: Check-out -> COMPLETED"]
    C -- "Xin đổi ca (POST /:id/swap-request)" --> I["Kiểm tra ca tương lai (>= hôm nay)\n& kiểm tra trùng lịch sớm (409)"]
    I --> J["3 chế độ: SWAP_WITH_SHIFT / HANDOVER_TO_STAFF / CHANGE_SLOT"]
    J --> K["Quản lý duyệt (PATCH /:id/swap-review)\n-> Tự động hoán đổi / chuyển khung giờ"]
```

### 6.2. Bảng trường hợp & ràng buộc nghiệp vụ

| Nhóm nghiệp vụ | Trường hợp kiểm tra | Kết quả / Ràng buộc hệ thống |
| :--- | :--- | :--- |
| **Chấm công (`check-in`)** | Chấm công hộ ca đồng nghiệp | `403 ACCESS_DENIED`. |
| **Chấm công (`check-in`)** | `STAFF` chấm công cho ca ngày khác hôm nay (`doc.dateStr !== todayStr`) | `400 CHECKIN_WRONG_DATE` (chỉ Quản lý/Admin được chấm công bù). |
| **Chấm công GPS** | Chi nhánh bật `requireGpsCheckIn` nhưng thiếu GPS hoặc vượt `checkInRadiusMeters` | `400 GPS_REQUIRED_FOR_CHECKIN` / `400 GPS_OUT_OF_RANGE`. |
| **Đi muộn & Mở ca** | Check-in quá giờ bắt đầu > `10` phút; hoặc Mở ca POS khi có ca `SCHEDULED` hôm nay | Đánh dấu `LATE`; `autoCheckInTodayShift` tự Check-in ca lịch. |
| **Xin đổi ca (`swap-request`)** | Đổi ca trong quá khứ hoặc chuyển sang ngày quá khứ | `400 PAST_SHIFT_SWAP_FORBIDDEN`. |
| **Xin đổi ca (`swap-request`)** | `SWAP_WITH_SHIFT` hoặc `CHANGE_SLOT` bị trùng lịch | Phát hiện sớm `409 TARGET_STAFF_CONFLICT` / `REQUESTER_STAFF_CONFLICT` / `TARGET_SLOT_CONFLICT`. |
| **Duyệt đổi ca (`swap-review`)** | Quản lý chi nhánh duyệt `APPROVED` | Tự động cập nhật `staffId` hoặc `(dateStr, shiftType)` trên `WorkSchedule`. |

### 6.3. Các lỗ hổng đã phát hiện & vá trong Đợt 6
1. **`checkInShift` cho phép `STAFF` Check-in trước ca tương lai**: Đã chặn `400 CHECKIN_WRONG_DATE` nếu `doc.dateStr !== todayStr` (giờ Việt Nam).
2. **`requestSwap` cho phép đổi ca quá khứ & không phát hiện trùng lịch sớm**: Đã chặn `400 PAST_SHIFT_SWAP_FORBIDDEN` và kiểm tra trùng lịch ngay lúc gửi yêu cầu (`409`).

### 6.4. Dữ liệu Seed mẫu Đợt 6 (`BR-Q1`)

| Thời điểm | Nhân sự & Trạng thái | Mục đích Test |
| :--- | :--- | :--- |
| **Hôm qua** | `staff.q1` (`LATE`), `staff2.q1` (`COMPLETED`) | Test hiển thị lịch sử chấm công có GPS & khoảng cách. |
| **Hôm nay** | `staff.q1` (`CHECKED_IN`), `staff2.q1` (`SCHEDULED`) | Test Check-in GPS & tự động Check-in khi `staff2.q1` mở ca POS. |
| **Ngày mai** | `staff.q1` (`SPLIT`, `swapRequest: PENDING` ➔ `staff2.q1`) | Test Quản lý duyệt/từ chối đổi ca tự động áp dụng. |

---

## CHƯƠNG 7: DOANH SỐ, KPI CÁ NHÂN & TỔNG HỢP KIỂM TOÁN SEED (7/7 ĐỢT)

### 7.1. Luồng & Công thức KPI Cá nhân (`GET /api/v1/analytics/my-performance`)

```mermaid
flowchart LR
    A["STAFF mở /portal/my-performance\nLọc: today | 7d | 30d | month | quarter"] --> B["resolveDateRange()\nChuẩn hóa mốc +07:00 (Asia/Ho_Chi_Minh)"]
    B --> C["Truy vấn nghiêm ngặt theo\nstaffId === req.user.id"]
    C --> D["Tính Doanh thu ròng, Biểu đồ ngày,\nCơ cấu danh mục ròng & Đánh giá 5★"]
    D --> E["kpiAchievementPercent &\nestimatedCommission"]
```

- **Doanh thu ròng (`totalRevenue`)**: `∑ Math.max(0, totalAmount - refundedAmount)` trên các đơn `COMPLETED` / `PARTIALLY_RETURNED`.
- **Cơ cấu danh mục ròng (`categoryBreakdown`)**: `unitPrice * Math.max(0, quantity - returnedQuantity)`.
- **Đạt chỉ tiêu (`kpiAchievementPercent`)**: `(totalRevenue / monthlyKpiTarget) * 100`.
- **Hoa hồng ước tính (`estimatedCommission`)**: `Math.round(totalRevenue * (commissionRate / 100))` *(mặc định `0.5%`)*.

### 7.2. Các điểm đã phát hiện & vá trong Đợt 7
1. **`resolveDateRange` lệch múi giờ hệ thống**: Đã chuẩn hóa toàn bộ mốc `today`, `7d`, `30d`, `month`, `quarter` theo `+07:00` (`Asia/Ho_Chi_Minh`) khớp với `dailyChartAgg`.
2. **`categoryAgg` cộng cả phần hàng đã trả**: Đã trừ `items.returnedQuantity` khi tính doanh thu và số lượng từng danh mục.
3. **Kiểm toán chéo Seed (`seed-script.test.js`)**: Phát hiện phiếu bảo hành đang sửa `BH-Q1-TODAY-002` dùng nhầm Serial `MBA-M4-SOLD-VALID` (`SOLD`) ➔ đã tách riêng Serial `WAR-REPAIR-MBP-Q1` (`WARRANTY`), giữ `MBA-M4-SOLD-VALID` ở trạng thái `SOLD` để test tiếp nhận mới.

### 7.3. Bảng Tài khoản Seed & Kết quả Kiểm thử Toàn bộ Role Thu ngân

**Mật khẩu chung cho toàn bộ tài khoản Seed:** `123456`

| Tài khoản | Chi nhánh | Vai trò / Mục đích Test chính |
| :--- | :--- | :--- |
| **`staff.q1@techstore.com`** | `BR-Q1` (Quận 1) | Thu ngân chính: ca `SHF-TODAY-Q1-OPEN` đang mở, có đơn TM/QR/VNPAY, phiếu thu/chi, phản hồi Chuông 2 chiều, phiếu BH & lịch ca tuần. |
| **`staff2.q1@techstore.com`** | `BR-Q1` (Quận 1) | Thu ngân ca chiều Q1: dùng test Check-in GPS hôm nay, nhận đổi ca, và kiểm tra cách ly sở hữu ca POS/phiếu thu chi. |
| **`staff.tduc@techstore.com`** | `BR-TDUC` (Thủ Đức) | Thu ngân Thủ Đức: có ca `SHF-20261109-TD` lệch `-50.000₫` (`UNRESOLVED`) và đơn có Serial `TD-IP16-SOLD-01..03`. |
| **`manager.q1@techstore.com`** | `BR-Q1` (Quận 1) | Quản lý duyệt `APR-BM-Q1-001`, duyệt đổi ca `PENDING`, xử lý lệch két & ngoại lệ BH hết hạn. |
| **`manager.tduc@techstore.com`** | `BR-TDUC` (Thủ Đức) | Quản lý Thủ Đức: xử lý lệch két ca `SHF-20261109-TD`. |

**Kết quả kiểm thử tổng hợp sau khi hoàn tất cả 7 Đợt:**
- **Backend Integration (7/7 suites)**: **72/72 tests PASSED** (`pos-shift-settlement.test.js`, `order-flow.test.js`, `order-return.test.js`, `approvals-discrepancy.test.js`, `warranty.test.js`, `roster-attendance.test.js`, `seed-script.test.js` — `74.676s`).
- **Frontend Production Build (`vite build`)**: **PASSED** (`2682 modules`, `1.01s`).
