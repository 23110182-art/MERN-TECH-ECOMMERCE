# BÁO CÁO TIẾN ĐỘ TUẦN 12 (07/12/2026 – 13/12/2026)

**Tên đề tài:** Nghiên cứu công nghệ MERN Stack và xây dựng website thương mại điện tử cho chuỗi cửa hàng thiết bị công nghệ.  
**Mô hình triển khai:** Nền tảng bán lẻ đa kênh Omnichannel Retail Platform (Storefront B2C, Web POS, Branch Portal, HQ Admin) theo kiến trúc Modular Monolith (Backend) và Feature-based Architecture (Frontend).  
**Nhóm thực hiện:**
- Nguyễn Quốc Bảo – 23110182
- Trần Nguyễn Castrol – 23110185

**Giảng viên hướng dẫn:** Nguyễn Hữu Trung  
**Link GitHub Repository:** [https://github.com/Castrol-2k5/MERN-TECH-ECOMMERCE.git](https://github.com/Castrol-2k5/MERN-TECH-ECOMMERCE.git)

---

## I. MỤC TIÊU TUẦN 12 & TỔNG QUAN CÔNG VIỆC

### 1. Mục tiêu trọng tâm Tuần 12 (07/12/2026 – 13/12/2026)
- **Hợp nhất Trung tâm Kho Chi Nhánh 5-in-1:** Gộp 3 phân hệ Kho rời rạc (*Kho Chi Nhánh*, *Điều Chuyển Kho*, *Kiểm Kho & RMA*) thành một đầu mối thống nhất tại `/portal/inventory` với 5 tab ngang đồng bộ `?tab=`.
- **Kiểm toán & chuẩn hóa toàn diện 10/10 phân hệ của Role Quản lý Chi nhánh (`BRANCH_MANAGER`):** Hoàn tất rà soát, vá lỗ hổng phân quyền/tính toán, nâng cấp UX và đồng bộ Seed dữ liệu cho toàn bộ các màn hình vận hành cấp chi nhánh (*Phê duyệt đặc quyền*, *Két tiền & Ca thu ngân*, *Nhân sự & KPI đội ngũ*, *Chiến lược BI+ & Trung tâm Xuất báo cáo*, *Khiếu nại SLA*, *Lịch ca & Chấm công*, *Đơn hàng chi nhánh & Điều phối B2C*, *Đối soát & Bù trừ liên chi nhánh*, *Tiếp nhận bảo hành*).
- **Đóng gói Tài liệu Luồng Nghiệp vụ Role Quản lý Chi nhánh (`docs/QUY_TRINH_NGHIEP_VU_ROLE_QUAN_LY_CHI_NHANH.md`):** Hoàn chỉnh trọn bộ **10 Chương** kèm sơ đồ Mermaid, phân tách quyền và danh sách API/ràng buộc.

### 2. Những việc ĐÃ HOÀN THÀNH (100% Đạt mục tiêu Tuần 12)

#### A. Hợp nhất Trung tâm Kho Chi Nhánh 5-in-1 (`cf4755e`, `7663d1e`)
- Hợp nhất 3 trang cũ thành 5 tab ngang tại `/portal/inventory` (`stock`, `transfers`, `requests`, `stocktakes`, `rma`), tự động redirect các route cũ (`/portal/branch/transfers`, `/portal/branch/stocktaking`).
- Nâng cấp `SerialListDrawer` (tìm theo mã đơn hàng `orderCode` kèm điều hướng trực tiếp sang Đơn hàng chi nhánh), tách biệt rõ 2 chiều Đề xuất cấp hàng (`Chờ chi nhánh duyệt` vs `Phiếu đã gửi đi`, lọc danh mục N cấp không vỡ layout), và khép kín quy trình báo hỏng tại kho + xuất/hoàn tất lô RMA.

#### B. Phê duyệt Đặc quyền, Két tiền Ca Thu ngân & Nhân sự KPI (`5b2df6f`, `9f33667`, `c5a75a0`)
- **Phê duyệt đặc quyền (`/portal/manager/approvals`):** Khóa chặt phạm vi cấp chi nhánh (`level = 'BRANCH_MANAGER'`) cho Quản lý Chi nhánh, bổ sung lọc trạng thái/loại phiếu/tìm kiếm, hủy yêu cầu (`PATCH /:id/cancel`) và Seed đủ 4 loại phiếu (`HIGH_VALUE_RETURN`, `VOID_POS_ORDER`, `LARGE_CASH_OUT`, `BRANCH_OPEX`).
- **Két tiền & Ca Thu ngân (`/portal/shifts`):** Chuẩn hóa bộ lọc ngày/tháng dark-theme, tách riêng modal **Xử lý lệch ca** (Dual-Control & AuditLog) và bổ sung tính năng **Đóng ca cưỡng bức (`forceCloseShift`)** cho Quản lý Chi nhánh khi nhân viên quên chốt ca.
- **Nhân sự & KPI Đội ngũ (`/portal/branch/staff`):** Bổ sung 4 KPI tổng hợp theo kỳ, biểu đồ tăng trưởng 6 tháng, drill-down lịch sử ca trực & bảo hành khi click dòng nhân viên, cơ sở tham chiếu khi giao KPI/Hoa hồng, đổi mật khẩu nhanh cho Quản lý và **Xuất CSV**.

#### C. Chiến lược BI+, Trung tâm Xuất Báo Cáo 5 Bộ Hồ Sơ & Khiếu nại SLA (`7c1c7ce`, `03f854e`, `79fb917`)
- **Chiến lược BI+ (`/portal/branch/analytics`):** Tính tốc độ bán hàng thuần (trừ `returnedQuantity`), đối chiếu tồn khả dụng, bổ sung biểu đồ khung giờ cao điểm 24h (`00h–23h`), doanh thu & lãi gộp theo danh mục, tăng trưởng so với kỳ trước và link nhảy thẳng sang Kho Chi Nhánh.
- **Trung tâm Xuất Báo Cáo (Tab 2):** Tổng hợp trực tiếp (on-the-fly) **5 bộ báo cáo cốt lõi** (`END_OF_DAY`, `SALES_PROFIT`, `INVENTORY`, `STAFF_KPI`, `FINANCE_CASH`), hỗ trợ **Xuất CSV** (UTF-8 BOM) và **In / Xuất PDF** khổ A4.
- **Khiếu nại & Chăm sóc SLA (`/portal/branch/complaints`):** Bổ sung bộ đếm cảnh báo `Trễ SLA` (`CRITICAL` 4h, `HIGH` 24h, `NORMAL` 48h), lọc đa tiêu chí, liên kết chéo sang Đơn hàng & Bảo hành, và sửa lỗi `warranty-watchlist` loại trừ phiếu `CANCELLED`.

#### D. Lịch Ca Linh Động, Đơn Hàng Chi Nhánh, Đối Soát Bù Trừ & Bảo Hành (`35aac80`)
- **Lịch Ca & Chấm Công (`/portal/branch/roster`):** Bổ sung **Ca Linh Động (`CUSTOM`)** theo giờ tùy chỉnh (`06:00–23:59`), thuật toán `layoutDayShifts` chống đè cột các ca giao nhau, chặn xếp ca nhân viên ngừng hoạt động (`STAFF_INACTIVE`), đánh dấu vắng mặt (`PATCH /:id/absent`), bắt buộc nhập lý do + `AuditLog` khi Quản lý **Check-in / Check-out hộ** (`PROXY_REASON_REQUIRED`), từ chối đổi ca kèm `reviewNote` và bảng Tổng hợp chấm công tuần + **Xuất CSV**.
- **Đơn Hàng Chi Nhánh & Điều Phối B2C (`/portal/branch/orders`, `/portal/admin/orders-dispatch`):** Khóa quyền `PATCH /:id/allocate` chỉ dành cho `SUPER_ADMIN` + `AuditLog` (`ORDER_ALLOCATE`), thay `window.prompt` hủy đơn bằng **Modal dark-theme**, thêm **Xuất CSV** cho Quản lý, loại bỏ số liệu hard-code trên `B2COrderDispatchTable` và tính `slaRemaining` động theo `createdAt`.
- **Đối Soát & Bù Trừ Chuỗi (`/portal/settlements`):** Chỉ tạo phiếu cho đơn thanh toán tập trung (`VNPAY`, `STRIPE`, `BANK_TRANSFER` — bỏ qua `POS_STORE` / `CASH`), dùng giá vốn thực tế `costPrice`, đồng bộ hủy phiếu khi hoàn trả toàn bộ & tính lại tiền khi **trả một phần (`PARTIALLY_RETURNED`)**, tự sinh phiếu `CROSS_BRANCH_EXCHANGE`, hỗ trợ **Duyệt trả hàng loạt (`batch-settle`)**, **Phản ánh / Xử lý sai lệch**, sửa lỗi `$match` ObjectId trong `summaryAgg`, link nhảy tới Đơn hàng gốc và **Xuất CSV (Tất cả)**.
- **Tiếp nhận Bảo hành (`/portal/warranty-reception`):** Kiểm chứng bảo mật 2 lớp chặn `STAFF` duyệt miễn phí 0₫ cho máy hết hạn BH (`403 WARRANTY_EXPIRED_OVERRIDE_FORBIDDEN`) và bổ sung **Xuất CSV** phiếu bảo hành cho Quản lý.

### 3. Những việc CẦN LÀM TIẾP THEO
- **Tạo Pull Request (PR)** từ nhánh `feat/branch-manager-audit` vào `main` để nghiệm thu toàn bộ Role **Quản lý Chi nhánh (`BRANCH_MANAGER`)**.
- **Chuyển trọng tâm Tuần 13:** Kiểm toán toàn diện các phân hệ của Role **Giám đốc Chuỗi / HQ (`SUPER_ADMIN`)** (*HQ Command Center*, *Mua hàng NCC / PO*, *Chuỗi cung ứng*, *Tài chính & OPEX Chuỗi*, *Quản trị Danh mục / Sản phẩm / Chi nhánh*) và hoàn thiện các kịch bản **Storefront B2C (`CUSTOMER`)**.

---

## II. KẾT QUẢ THỰC HIỆN CHI TIẾT & MINH CHỨNG (ATTACH EVIDENCE)

### 1. Chuỗi Commit chuẩn mực Git trong Tuần 12 (Branch `feat/branch-manager-audit`)

| Mã Commit | Nội dung Công việc (Commit Message) | Phạm vi Tác động |
|---|---|---|
| `cf4755e` | `feat(inventory): unify 5-tab branch warehouse hub and harden transfers, stocktakes, pull requests, and RMA` | Trung tâm Kho Chi Nhánh 5-in-1 |
| `7663d1e` | `docs(branch-manager): add Chapter 1 warehouse spec and Week 11 report` | Tài liệu Chương 1 & Báo cáo Tuần 11 |
| `5b2df6f` | `feat(approvals): upgrade ManagerApprovalsPage, add cancel/search/level scoping, seed & Chapter 2 docs` | Phê duyệt Đặc quyền (Chương 2) |
| `9f33667` | `fix(shifts): fix discrepancy resolution & UI filters, add manager force-close, seed & Chapter 3 docs` | Két tiền & Ca Thu ngân (Chương 3) |
| `c5a75a0` | `feat(staff-kpi): upgrade team KPI charts, drill-down drawer, 6m benchmark, CSV export, quick password & Chapter 4 docs` | Nhân sự & KPI Đội ngũ (Chương 4) |
| `7c1c7ce` | `feat(branch-strategy): fix net velocity & available stock, add 24h peak hours, daily trend & inventory cross-links` | Chiến lược Chi nhánh BI+ |
| `03f854e` | `feat(branch-analytics): add 5-report hub (CSV/PDF), BI+ gross profit, period growth, category breakdown & Chapter 5 docs` | Trung tâm Báo Cáo 5 Hồ sơ (Chương 5) |
| `79fb917` | `feat(complaints): add SLA timers, filters, watchlist CANCELLED fix, order/warranty cross-links, seed & Chapter 6 docs` | Khiếu nại & Chăm sóc SLA (Chương 6) |
| `35aac80` | `feat(branch-manager): finalize roster, branch orders, settlement & warranty audit (ch7-10)` | Lịch ca, Đơn hàng, Bù trừ & Bảo hành (Chương 7–10) |
| *(Docs Commit)* | `docs(week-12): add Week 12 progress report and seed-script test fix` | `docs/BAO_CAO_TIEN_DO_TUAN_12.md`, `seed-script.test.js` |

### 2. Ma trận Kết quả Kiểm thử Tự động Backend (12/12 Suites Role Quản lý Chi nhánh)

| Nhóm Kiểm thử (Test Suite) | Số Test Cases | Kết quả | Nội dung Nghiệp vụ Đã Kiểm chứng |
|---|---|---|---|
| `tests/integration/inventory.test.js` | 19 / 19 passed | **PASS** | Tồn kho, điều chỉnh OCC, bulk import, chuyển kho Multi-SKU, hủy phiếu, `receivedItems` & sai lệch |
| `tests/integration/warranty.test.js` | 14 / 14 passed | **PASS** | State machine bảo hành, chặn `STAFF` duyệt 0₫ hết hạn, ngoại lệ `BRANCH_MANAGER`, `PosShift` |
| `tests/integration/approvals-discrepancy.test.js` | 9 / 9 passed | **PASS** | Ngưỡng duyệt >5tr/>1tr, phân cấp `BRANCH_MANAGER` vs `EXECUTIVE`, hủy yêu cầu & AuditLog |
| `tests/integration/branch-manager-staff-kpi.test.js` | 6 / 6 passed | **PASS** | Nhân sự, KPI/Hoa hồng, biểu đồ 6 tháng, drill-down ca trực & đổi mật khẩu nhanh |
| `tests/integration/stocktake-rma.test.js` | 6 / 6 passed | **PASS** | Kiểm kho Serial + Hàng số lượng, Pull Transfer, báo hỏng tại kho & hoàn tất RMA |
| `tests/integration/pos-shift-settlement.test.js` | 6 / 6 passed | **PASS** | Mở/chốt ca, `forceCloseShift`, giải trình lệch quỹ, Dual-Control & đối soát bù trừ |
| `tests/integration/roster-attendance.test.js` | 4 / 4 passed | **PASS** | Ca cố định & `CUSTOM`, chặn `STAFF_INACTIVE`, đánh dấu `ABSENT`, lý do Check-in hộ & đổi ca 3 chế độ |
| `tests/integration/settlement.test.js` | 3 / 3 passed | **PASS** | Loại trừ `CASH`, giá vốn thực tế, trả 1 phần, `CROSS_BRANCH_EXCHANGE`, `batch-settle` & báo sai lệch |
| `tests/integration/order-dispatch.test.js` | 3 / 3 passed | **PASS** | Khóa `allocate` chỉ cho `SUPER_ADMIN` (`403` với Manager), `dispatch` gán Serial & tìm kiếm đơn |
| `tests/integration/order-return.test.js` | 3 / 3 passed | **PASS** | Trả hàng 1 phần (`GOOD`) & phần còn lại (`DEFECTIVE`), hoàn kho/Serial & đồng bộ `PosShift` |
| `tests/integration/branch-strategy-complaints.test.js` | 2 / 2 passed | **PASS** | Chiến lược BI+, tốc độ bán, hàng tồn >30 ngày, Escalation khiếu nại & Watchlist bảo hành |
| `tests/integration/seed-script.test.js` | 1 / 1 passed | **PASS** | Smoke test đổ Seed 3 tầng (`BR-HQ`, `BR-Q1`, `BR-TDUC`) & kiểm chứng API chéo toàn hệ thống |
| **TỔNG CỘNG (12/12 Suites)** | **76 / 76 passed** | **100% PASS** | Chạy lại `seed-script.test.js` sau khi bổ sung `?limit=50` cho `my-orders` (`5.914 s`) |

### 3. Kết quả Kiểm tra Chất lượng Code & Frontend Build
- **ESLint Backend (`npm --prefix code/server run lint`):** **0 errors** (20 warnings cũ không nằm trong phạm vi thay đổi).
- **Frontend Production Build (`npm --prefix code/client run build`):** Thành công (`vite v8.3.0`, `2684 modules transformed`, `built in 1.15s`, 0 lỗi biên dịch).

---

## III. 🤖 NHẬT KÝ LÀM CHỦ AI (AI USAGE LOG - TC2.3)

### 📌 Trường hợp 1: Phát hiện lỗi Mongoose `aggregate $match` trả về `0` cho KPI Đối soát Bù trừ
- **Bối cảnh:** Khi viết integration test cho `SettlementService.getSettlements`, dù mảng `settlements` trả về đúng 2 phiếu của Chi nhánh Q1, nhưng 3 thẻ tổng hợp `summary` (`totalSettled`, `totalPendingPayable`, `totalFulfillmentFees`) lại trả về `0`.
- **Nguyên nhân gốc rễ:** `InterBranchSettlement.find(filter)` tự động ép kiểu chuỗi `currentUser.branchId` từ JWT sang `ObjectId`, còn `InterBranchSettlement.aggregate([{ $match: filter }])` **không tự cast** chuỗi sang `ObjectId` nên `$match` không khớp bản ghi nào.
- **Refactoring của sinh viên:** Ép kiểu tường minh `new mongoose.Types.ObjectId(...)` cho `userBranchId` / `branchId` trong `SettlementService.getSettlements`, đồng thời loại trừ phiếu `CANCELLED` khỏi `totalFulfillmentFees` — test `settlement.test.js` pass 3/3 ngay sau khi sửa.

### 📌 Trường hợp 2: Phát hiện sai sót dòng tiền COD & giá vốn ước lượng ở Đối soát Bù trừ
- **Bối cảnh:** `SettlementService.recordOrderSettlement` ban đầu chỉ kiểm tra `orderType !== 'POS_STORE'` và tính cứng `cogsAmount = orderAmount * 0.85`.
- **Rủi ro thực tế:** Các đơn Online/Click & Collect thanh toán **tiền mặt (`CASH` / COD) tại showroom** do chi nhánh trực tiếp thu tiền vẫn bị ghi nhận thành "HQ nợ chi nhánh 88%", và không phản ánh đúng giá vốn `costPrice` của từng mặt hàng.
- **Refactoring của sinh viên:** Giới hạn chỉ phát sinh phiếu khi `paymentMethod` thuộc kênh tập trung (`VNPAY`, `STRIPE`, `BANK_TRANSFER`), tính `cogsAmount` từ `costPrice * quantity` thực tế, và gắn hook `cancelOrderSettlement` / `recalculateAfterPartialReturn` / `recordCrossBranchExchange` vào vòng đời Đơn hàng & Đổi/Trả.

### 📌 Trường hợp 3: Kiểm chứng ngược quyền `allocateOrder` & giới hạn phân trang khi Seed mở rộng
- **Bối cảnh:** Khi khóa `PATCH /api/v1/orders/:id/allocate` chỉ cho `SUPER_ADMIN` và bổ sung 5 đơn mẫu mới cho `BR-Q1` vào `seedExpansion.js`, bộ test tích hợp lập tức phát hiện 2 điểm: (1) `order-dispatch.test.js` trước đó đang dùng token Manager để test `/allocate`, và (2) `seed-script.test.js` gọi `/orders/my-orders` không truyền `limit` nên đơn mẫu cũ bị đẩy sang trang 2 khi tổng đơn của `customerUser` vượt quá 10.
- **Refactoring của sinh viên:** Cập nhật `order-dispatch.test.js` kiểm chứng rõ `BRANCH_MANAGER` bị chặn `403` còn `SUPER_ADMIN` thành công `200`, và truyền `?limit=50` ở `seed-script.test.js` để xác minh toàn bộ đơn Seed.

---

## IV. BẢNG ĐỐI CHIẾU TIÊU CHÍ RUBRIC KHOA CNTT (TỰ ĐÁNH GIÁ)

| Tiêu chí | Mô tả Đánh giá Mức Xuất sắc | Minh chứng Thực tế Tuần 12 | Trạng thái |
|---|---|---|---|
| **TC2.1 - Thực thi Kế hoạch & Scope** | Hoàn thành 100% kiểm toán, hợp nhất Kho 5-in-1 & chuẩn hóa 10/10 phân hệ `BRANCH_MANAGER`. | Đạt trọn vẹn kế hoạch Tuần 12 đề ra từ Tuần 11, phủ đủ 10 chương nghiệp vụ. | **Đạt** |
| **TC2.2 - Chất lượng Kiến trúc & Code** | Khép kín phân quyền RBAC, chuẩn hóa tính toán `aggregate` / COGS / SLA & AuditLog. | Vá các lỗ hổng thực tế (`allocateOrder`, `aggregate $match`, `PROXY_REASON_REQUIRED`, `PARTIALLY_RETURNED`). | **Đạt** |
| **TC2.3 - Làm chủ AI (AI Mastery)** | Chủ động phát hiện bất cập qua test tích hợp & đối chiếu nghiệp vụ thực tế. | 3 Case Study thực tế trong Mục III (`$match ObjectId`, COD/COGS Settlement, Test/Seed Invariant). | **Đạt** |
| **TC2.4 - Kiểm thử & Độ tin cậy** | Toàn bộ integration tests, ESLint và production build đều pass 100%. | 12/12 suites (**76/76 tests PASSED**), ESLint **0 errors**, Vite build (`2684 modules`, `1.15s`). | **Đạt** |
| **TC2.5 - Quản trị Phiên bản (Git)** | Lịch sử commit sạch sẽ, tách bạch theo từng chương/module trên nhánh riêng. | 10 commits chuẩn Conventional Commits trên `feat/branch-manager-audit`. | **Đạt** |
| **TC2.6 - Đóng gói & Tài liệu** | Đầy đủ tài liệu luồng nghiệp vụ 10 chương và báo cáo tiến độ Tuần 12. | `docs/QUY_TRINH_NGHIEP_VU_ROLE_QUAN_LY_CHI_NHANH.md` & `docs/BAO_CAO_TIEN_DO_TUAN_12.md`. | **Đạt** |
