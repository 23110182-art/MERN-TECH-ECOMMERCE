# BÁO CÁO TIẾN ĐỘ TUẦN 11 (30/11/2026 – 06/12/2026)

**Tên đề tài:** Nghiên cứu công nghệ MERN Stack và xây dựng website thương mại điện tử cho chuỗi cửa hàng thiết bị công nghệ.  
**Mô hình triển khai:** Nền tảng bán lẻ đa kênh Omnichannel Retail Platform (Storefront B2C, Web POS, Branch Portal, HQ Admin) theo kiến trúc Modular Monolith (Backend) và Feature-based Architecture (Frontend).  
**Nhóm thực hiện:**
- Nguyễn Quốc Bảo – 23110182
- Trần Nguyễn Castrol – 23110185

**Giảng viên hướng dẫn:** Nguyễn Hữu Trung  
**Link GitHub Repository:** [https://github.com/Castrol-2k5/MERN-TECH-ECOMMERCE.git](https://github.com/Castrol-2k5/MERN-TECH-ECOMMERCE.git)

---

## I. MỤC TIÊU TUẦN 11 & TỔNG QUAN CÔNG VIỆC

### 1. Mục tiêu trọng tâm Tuần 11 (30/11/2026 – 06/12/2026)
- **Kiểm toán toàn diện 7/7 phân hệ của Role Thu ngân (`STAFF`):** Rà soát toàn bộ luồng nghiệp vụ đầu-cuối, lỗ hổng bảo mật/tính toán và ràng buộc dữ liệu qua 7 đợt tuần tự (Ca trực & Két tiền, Web POS, Click & Collect & Đổi/Trả, Phê duyệt & Thông báo 2 chiều, Quầy Bảo hành, Lịch ca & Chấm công GPS, Doanh số/KPI & Seed).
- **Chuẩn hóa Luồng Bảo hành & Lịch ca 3 chế độ đổi ca:** Hợp nhất luồng Quầy Tiếp nhận Bảo hành (`START_DIAGNOSIS`, `CANCELLED`, hàng chờ Online, tự lập phiếu thu `IN` vào `PosShift`, chặn `STAFF` duyệt miễn phí 0₫ cho máy hết hạn BH) và nâng cấp đổi ca 3 chế độ tự động áp dụng (`SWAP_WITH_SHIFT`, `HANDOVER_TO_STAFF`, `CHANGE_SLOT`).
- **Đóng gói Tài liệu Luồng Nghiệp vụ Role Thu ngân & Seed toàn vẹn:** Xuất bản tài liệu chuẩn `docs/QUY_TRINH_NGHIEP_VU_ROLE_THU_NGAN.md` kèm sơ đồ Mermaid, ma trận trường hợp và bộ dữ liệu Seed kiểm chứng chéo.
- **Đóng gói Git & Tạo Pull Request hoàn tất Role Thu ngân:** Chia nhỏ lịch sử commit theo đúng chuẩn Conventional Commits trên nhánh `fix/system-hardening-and-ux-polish` và sẵn sàng tạo Pull Request vào `main`.

### 2. Những việc ĐÃ HOÀN THÀNH (100% Đạt mục tiêu Tuần 11)

#### A. Chuẩn hóa & Vá lỗ hổng Giao dịch Quầy, Két tiền & Phê duyệt (`866194d`)
- **Đợt 1 – Ca trực & Két tiền (`posShift.service.js`):** Ép `branchId` ở `openShift` với non-`SUPER_ADMIN`, kiểm tra chủ ca + số dư két ở `recordCashDrop`, khóa chủ ca ở `recordCashVoucher` cho `STAFF`, kiểm tra khớp tổng mệnh giá tờ tiền (`DENOMINATION_MISMATCH`) & bắt buộc `discrepancyNote` khi lệch quỹ (`DISCREPANCY_NOTE_REQUIRED`), sửa populate `branchCode` và bổ sung Dual-Control ở `resolveDiscrepancy`.
- **Đợt 2 – Web POS Bán hàng (`order.model.js`, `order.dto.js`, `order.service.js`, `orderAdapter.js`):** Bổ sung `Order.discountAmount` với hạn mức Thu ngân `min(500.000₫, 5%)` (`403 DISCOUNT_LIMIT_EXCEEDED`), đồng bộ `PosShiftService.recordCashSale(..., finalTotal)` và tự động liên kết `customerId` theo SĐT CRM (`buildPhoneVariants`).
- **Đợt 3 – Click & Collect & Đổi/Trả 2 chiều (`order.service.js`, `orderReturn.service.js`):** Khóa `dispatchOrder` chỉ nhận `PENDING`/`PROCESSING`; bắt buộc đủ Serial và kiểm tra `s.branchId` ở `completeOrder`; chặn `STAFF` hoàn chênh lệch > `5.000.000₫` khi sửa giỏ `PAID`; khóa cross-branch và atomic trừ kho trước ở `exchangeSku`; chuẩn hóa hoàn tiền theo tỷ lệ `discountAmount`, bắt buộc ca mở khi hoàn `CASH`, và pre-flight `newItems` trước khi chạy Vế 1 trong `processPosExchange`.
- **Đợt 4 – Phê duyệt & Chuông 2 chiều (`approval.service.js`, `ApprovalAlertBell.jsx`):** Khóa `STAFF` gửi `LARGE_CASH_OUT` vào ca đồng nghiệp (`403 ACCESS_DENIED`), chặn `STAFF` gửi `EXECUTIVE_EXPENSE` (`403 FORBIDDEN`), chuẩn hóa `HIGH_VALUE_RETURN` theo `remainingQty` + `discountAmount`, và lọc `getAlerts` của `BRANCH_MANAGER` chỉ đếm cấp `BRANCH_MANAGER`.

#### B. Bảo hành Service Desk, Lịch ca 3 chế độ & KPI Thu ngân (`f120d4e`)
- **Đợt 5 – Quầy Tiếp nhận & Theo dõi Bảo hành (`warranty.service.js`):** Đồng bộ hàng chờ Online, chuyển `DIAGNOSING`/`CANCELLED`, chặn `STAFF` duyệt 0₫ máy hết hạn BH, tự lập phiếu thu `IN` vào `PosShift` khi thu phí `CASH`, khóa 0₫ cho `REPAIR_REJECTED` và chuẩn hóa tra cứu khách hàng qua `buildPhoneVariants`.
- **Đợt 6 – Lịch ca & Chấm công GPS (`roster.service.js`):** Hỗ trợ 3 chế độ đổi ca tự động áp dụng (`SWAP_WITH_SHIFT`, `HANDOVER_TO_STAFF`, `CHANGE_SLOT`) kèm `GET /roster/colleagues`; chặn `STAFF` Check-in sai ngày (`400 CHECKIN_WRONG_DATE`), chặn đổi ca quá khứ (`400 PAST_SHIFT_SWAP_FORBIDDEN`) và phát hiện trùng lịch sớm (`409`).
- **Đợt 7 – Doanh số & KPI Cá nhân (`staffAnalytics.service.js`):** Chuẩn hóa toàn bộ `resolveDateRange` sang múi giờ Việt Nam `+07:00` (`Asia/Ho_Chi_Minh`) và trừ `returnedQuantity` trong biểu đồ cơ cấu danh mục (`categoryAgg`).

#### C. Giao diện Frontend Portal & Web POS (`3accb36`)
- Cập nhật đồng bộ UI Thu ngân & Quản lý chi nhánh trên `PosPage`, `PosCheckoutPanel`, `PosPickupOrdersModal`, `PosReturnOrdersModal`, `ShiftControlModal`, `BranchOrdersPage`, `WarrantyReceptionPage`, `RmaTicketForm`, `BranchRosterPage`, `ApprovalAlertBell`, `MyPerformancePage`, `PortalLayout` và `AppRoutes`.

#### D. Dữ liệu Seed Toàn vẹn & Tài liệu Nghiệp vụ (`6f5f332` & Docs Commit)
- Chuẩn hóa lại toàn bộ Seed dữ liệu mẫu cho Thu ngân (`seed.js`, `seedExpansion.js`): đồng bộ mốc thời gian `SHF-20261109-Q1`, gắn Serial thật cho `ORD-POS-TD-OK01` & `ORD-POS-TD-RET01`, bổ sung `ORD-POS-Q1-DISCOUNT-01`, tách riêng Serial `WAR-REPAIR-MBP-Q1` (`WARRANTY`) cho `BH-Q1-TODAY-002` và bổ sung kiểm tra bất biến chéo trong `seed-script.test.js`.
- Xuất bản trọn bộ **7 Chương** tài liệu nghiệp vụ chi tiết tại `docs/QUY_TRINH_NGHIEP_VU_ROLE_THU_NGAN.md`.

#### E. Kiểm toán & Nâng cấp 3 Phân hệ Kho — Role Quản lý Chi nhánh (`feat/branch-manager-audit`)
- **Kho Chi Nhánh (`/portal/inventory`):** Nâng cấp lọc **Danh mục phân cấp N cấp** (`parentId`), đồng bộ ngưỡng cảnh báo `minStock`, bổ sung API & modal **cập nhật vị trí quầy kệ** (`PATCH /api/v1/inventory/shelf-location`), và nâng cấp `SerialListDrawer` hiển thị + tìm kiếm chéo theo **mã đơn hàng (`orderCode`)** với các máy `SOLD`/`RESERVED`/`WARRANTY` cùng badge tuổi tồn kho (`Tồn Xd`).
- **Điều Chuyển Kho (`/portal/branch/transfers`):** Nâng cấp tạo phiếu **Multi-SKU** + bộ lọc Danh mục N cấp $\rightarrow$ Sản phẩm còn tồn $\rightarrow$ SKU + thông tin vận chuyển (`carrierInfo`); bổ sung **Hủy phiếu `IN_TRANSIT`** hoàn kho & Serial; giao diện **bảng xổ dòng chi tiết (Expandable Row)** tối ưu thu gọn Serial số lượng lớn; nâng cấp modal **Kiểm đếm nhập kho** (lưới 3 cột Serial + đếm số lượng thực nhận cho hàng không Serial `receivedItems`); và khép kín quy trình xử lý sai lệch (`PATCH /transfers/:id/resolve-discrepancy`).
- **Kiểm Kho, Đề Xuất Cấp Hàng & RMA (`/portal/branch/stocktaking`):**
  - *Tab Kiểm kho:* Snapshot đồng thời **Serial `IN_STOCK` + Hàng quản lý Số lượng (`quantityItems`)**, gom nhóm Serial theo SKU có Tên SP & SKU, hỗ trợ 3 bộ lọc (`Thiếu` / `Đã khớp` / `Thừa`), bấm tích tay hoặc bỏ tích (`removeSerials`), và nút `Khớp đủ SKU này`.
  - *Tab Đề xuất cấp hàng (Pull Transfer):* Hỗ trợ tạo phiếu **Multi-SKU** + Danh mục N cấp, tách 2 chiều **`Chờ chi nhánh duyệt`** / **`Phiếu đã gửi đi`**, bổ sung **Hủy phiếu** (`PATCH /transfer-requests/:id/cancel`), và **Duyệt & Xuất chuyển kho 1 chạm** (tự động sinh phiếu `TRF-...` `IN_TRANSIT`), đồng thời nối link trực tiếp từ modal *Tìm nguồn xin hàng* ở Kho Chi Nhánh.
  - *Tab Hàng lỗi RMA:* Tìm kiếm & `Chọn tất cả`, bổ sung cơ chế **Chủ động báo hỏng máy tại kho** (`POST /rma-outbound/mark-defective`: `IN_STOCK` $\rightarrow$ `DEFECTIVE`, tự trừ `1` tồn bán & ghi `AuditLog`), xổ dòng chi tiết lịch sử RMA, và **Hoàn tất RMA** (`PATCH /rma-outbound/:id/complete` hỗ trợ hoàn kho `RETURNED_TO_STOCK` hoặc đóng lô `REPLACED_OR_CREDITED`).

### 3. Những việc CẦN LÀM TIẾP THEO
- **Tạo Pull Request (PR)** từ nhánh `fix/system-hardening-and-ux-polish` vào `main` để đóng băng và nghiệm thu chính thức toàn bộ Role Thu ngân.
- **Chuyển trọng tâm Tuần 12:** Hợp nhất 3 phân hệ Kho thành 1 **Trung tâm Kho Chi Nhánh (5 tab)** tại `/portal/inventory` trên nhánh `feat/branch-manager-audit` và tiếp tục kiểm toán các phân hệ còn lại của `BRANCH_MANAGER` (Đơn hàng Chi nhánh, Khiếu nại, Giám sát Ca, Nhân sự & Lịch ca), `SUPER_ADMIN` và `CUSTOMER`.

---

## II. KẾT QUẢ THỰC HIỆN CHI TIẾT & MINH CHỨNG (ATTACH EVIDENCE)

### 1. Chuỗi Commit chuẩn mực Git trong Tuần 11 (Branch `fix/system-hardening-and-ux-polish`)

| Mã Commit | Nội dung Công việc (Commit Message) | Phạm vi Tác động |
|---|---|---|
| `866194d` | `feat(orders,shifts): harden POS checkout, C&C handover, 2-sided exchange/return and cash drawer` | Orders, Shifts, Approvals, Serials & Integration Tests |
| `f120d4e` | `feat(warranty,roster,analytics): unify warranty service desk, 3-mode shift swap and staff KPI` | Warranty, Roster/GPS, Staff Analytics & Integration Tests |
| `3accb36` | `feat(portal,pos): upgrade cashier POS, C&C pickup, exchange/return, warranty and roster UI` | Toàn bộ Frontend POS, Portal & Storefront Checkout |
| `6f5f332` | `chore(seed): align cashier seed data and add cross-module invariant checks` | `seed.js`, `seedExpansion.js` & `seed-script.test.js` |
| *(Docs Commit)* | `docs: add cashier business flow spec and week 10-11 progress reports` | `docs/QUY_TRINH_NGHIEP_VU_ROLE_THU_NGAN.md`, `BAO_CAO_TIEN_DO_TUAN_10/11.md`, `docs/minh_chung/` |

### 2. Ma trận Kết quả Kiểm thử Tự động Backend (7/7 Suites Role Thu ngân)

Kết quả chạy đồng thời toàn bộ 7 bộ test tích hợp sau bản sửa cuối cùng:

| Nhóm Kiểm thử (Test Suite) | Số Test Cases | Kết quả | Nội dung Nghiệp vụ Đã Kiểm chứng |
|---|---|---|---|
| `tests/integration/pos-shift-settlement.test.js` | 6 / 6 passed | **PASS** | Mở/chốt ca, mệnh giá, giải trình lệch quỹ, Dual-Control, khóa chủ ca |
| `tests/integration/order-flow.test.js` | 38 / 38 passed | **PASS** | POS checkout, chiết khấu 5%/500k, CRM auto-link, C&C, đổi/trả 2 vế, race condition |
| `tests/integration/order-return.test.js` | 3 / 3 passed | **PASS** | Hoàn kho `GOOD` vs `DEFECTIVE`, trừ quỹ ca `PosShift`, AuditLog |
| `tests/integration/approvals-discrepancy.test.js` | 7 / 7 passed | **PASS** | Ngưỡng >5tr/>1tr, khóa chủ ca & `EXECUTIVE_EXPENSE`, chuông 2 chiều |
| `tests/integration/warranty.test.js` | 14 / 14 passed | **PASS** | State machine bảo hành, chống duyệt 0₫ hết hạn, thu phí `CASH`, Online queue |
| `tests/integration/roster-attendance.test.js` | 3 / 3 passed | **PASS** | Xếp ca, 3 chế độ đổi ca, chặn check-in sai ngày & đổi ca quá khứ |
| `tests/integration/seed-script.test.js` | 1 / 1 passed | **PASS** | Kiểm toán chéo toàn bộ quỹ `PosShift`, `my-performance` & `WarrantyTicket` ↔ `Serial` |
| **TỔNG CỘNG (7/7 Suites Role Thu ngân)** | **72 / 72 passed** | **100% PASS** | Tổng thời gian thực thi: `74.676 s` |

Bổ sung kết quả kiểm thử tự động các phân hệ Kho — Role Quản lý Chi nhánh (`feat/branch-manager-audit`):

| Nhóm Kiểm thử (Test Suite) | Số Test Cases | Kết quả | Nội dung Nghiệp vụ Đã Kiểm chứng |
|---|---|---|---|
| `tests/integration/inventory.test.js` | 19 / 19 passed | **PASS** | Tồn kho chi nhánh, RBAC, điều chỉnh OCC, bulk import, chuyển kho Multi-SKU, hủy phiếu, `receivedItems` & xử lý sai lệch |
| `tests/integration/stocktake-rma.test.js` | 6 / 6 passed | **PASS** | Kiểm kho Serial + Hàng số lượng, `removeSerials`, Pull Transfer & hủy yêu cầu, RMA Outbound, hoàn tất RMA & báo hỏng tại kho |
| `tests/integration/seed-script.test.js` | 1 / 1 passed | **PASS** | Kiểm chứng toàn bộ dữ liệu mẫu đa vai trò (bao gồm các case Kho, Điều chuyển & Kiểm kho thật tại Q1) |
| **TỔNG CỘNG (3/3 Suites Phân hệ Kho)** | **26 / 26 passed** | **100% PASS** | Tổng thời gian thực thi: `35.546 s` |

### 3. Kết quả Kiểm tra Frontend Production Build
Chạy lệnh `npm --prefix code/client run build` (Vite v8.3.0 + React):
- **Trạng thái:** Thành công (`built in 1.32s`, 0 lỗi biên dịch).
- **Quy mô bundle:** `2682 modules transformed`.

---

## III. 🤖 NHẬT KÝ LÀM CHỦ AI (AI USAGE LOG - TC2.3)

### 📌 Trường hợp 1: Phát hiện lỗ hổng Chiết khấu POS `[F8]` & Hoàn tiền lố trên đơn có giảm giá
- **Bối cảnh:** Khi kiểm toán Đợt 2 & Đợt 3, phát hiện nút giảm giá `[F8]` trên `PosCheckoutPanel` trừ tiền trên hóa đơn K80 nhưng `toPosCheckoutPayload` cố tình không gửi lên Backend, đồng thời `OrderReturnService.processReturn` tính tiền hoàn theo `unitPrice * qtyToReturn` mà bỏ qua `discountAmount`.
- **Rủi ro thực tế:** `PosShift.cashSales` cộng dư tiền chưa giảm giá gây lệch âm két ảo cuối ca; và khi khách trả hàng đơn đã giảm giá 500.000₫, hệ thống lại hoàn nguyên giá gốc dẫn đến thất thoát tiền mặt.
- **Phân tích & Refactoring của sinh viên:** Bổ sung `Order.discountAmount`, áp hạn mức Thu ngân `min(500.000₫, 5%)` (`403 DISCOUNT_LIMIT_EXCEEDED`), đồng bộ `recordCashSale(..., finalTotal)`, và chuẩn hóa công thức hoàn tiền theo tỷ lệ giảm giá kèm chặn trần `order.totalAmount - refundedAmount`.

### 📌 Trường hợp 2: Đảm bảo tính nguyên tử (Atomicity) trong Đổi/Trả 2 vế & Chuyển kho SKU
- **Bối cảnh:** Trong `OrderReturnService.processPosExchange` (Vế 1 trả hàng cũ, Vế 2 tạo đơn POS mới) và `OrderService.exchangeSku`, việc hoàn kho/Serial cũ diễn ra trước khi kiểm tra đủ điều kiện cho sản phẩm/Serial mới.
- **Rủi ro thực tế:** Nếu Vế 2 thiếu Serial hoặc hết tồn kho, Vế 1 đã lỡ chuyển đơn gốc sang `RETURNED` và hoàn kho, gây sai lệch trạng thái đơn hàng và tồn kho.
- **Phân tích & Refactoring của sinh viên:** Đưa toàn bộ bước pre-flight kiểm tra SKU, tồn kho khả dụng (cộng cả hàng `GOOD` đang trả nếu cùng SKU) và Serial mới lên trước Vế 1 trong `processPosExchange`; đồng thời trừ kho atomic SKU mới sau khi validate `newSerialNumber` trong `exchangeSku`.

### 📌 Trường hợp 3: Kiểm toán chéo Seed bằng Invariant Test tự động phát hiện Serial lệch trạng thái
- **Bối cảnh:** Trong Đợt 7, sinh viên bổ sung assertion bất biến vào `seed-script.test.js` yêu cầu mọi `WarrantyTicket` đang mở (`REPAIRING`/`DIAGNOSING`) phải có `Serial.status === 'WARRANTY'`.
- **Phát hiện thực tế:** Test tự động báo lỗi ngay vì phiếu `BH-Q1-TODAY-002` (`REPAIRING`) trong `seedExpansion.js` dùng chung Serial `MBA-M4-SOLD-VALID` vốn được tạo ở trạng thái `SOLD` để test tiếp nhận mới.
- **Refactoring của sinh viên:** Tách riêng Serial `WAR-REPAIR-MBP-Q1` (`WARRANTY`) cho `BH-Q1-TODAY-002`, giữ nguyên `MBA-M4-SOLD-VALID` ở trạng thái `SOLD`, đưa bộ test toàn vẹn Seed lên `72/72` passed.

---

## IV. BẢNG ĐỐI CHIẾU TIÊU CHÍ RUBRIC KHOA CNTT (TỰ ĐÁNH GIÁ)

| Tiêu chí | Mô tả Đánh giá Mức Xuất sắc | Minh chứng Thực tế Tuần 11 | Trạng thái |
|---|---|---|---|
| **TC2.1 - Thực thi Kế hoạch & Scope** | Hoàn thành 100% kiểm toán & chuẩn hóa Role Thu ngân. | Hoàn tất 7/7 đợt kiểm toán + tài liệu `QUY_TRINH_NGHIEP_VU_ROLE_THU_NGAN.md`. | **Đạt** |
| **TC2.2 - Chất lượng Kiến trúc & Code** | Khép kín lỗ hổng RBAC, cross-branch, tính nguyên tử & đồng bộ múi giờ `+07:00`. | Vá triệt để 20+ điểm trên Orders, Shifts, Approvals, Warranty, Roster, Analytics. | **Đạt** |
| **TC2.3 - Làm chủ AI (AI Mastery)** | Chủ động phát hiện sai sót nghiệp vụ tinh vi & viết invariant test khóa cứng. | 3 Case Study thực tế trong Mục III (Discount/Refund, Pre-flight Exchange, Seed Invariant). | **Đạt** |
| **TC2.4 - Kiểm thử & Độ tin cậy** | Toàn bộ integration test suites và build production pass 100%. | 7/7 suites (**72/72 tests PASSED**) & Vite build (`2682 modules`, `1.01s`). | **Đạt** |
| **TC2.5 - Quản trị Phiên bản (Git)** | Chia commit sạch theo Conventional Commits, sẵn sàng tạo Pull Request. | 5 commit tách bạch theo module (`866194d`, `f120d4e`, `3accb36`, `6f5f332`, docs). | **Đạt** |
| **TC2.6 - Đóng gói & Tài liệu** | Đầy đủ tài liệu luồng nghiệp vụ 7 chương và báo cáo tiến độ Tuần 11. | `docs/QUY_TRINH_NGHIEP_VU_ROLE_THU_NGAN.md` & `docs/BAO_CAO_TIEN_DO_TUAN_11.md`. | **Đạt** |
