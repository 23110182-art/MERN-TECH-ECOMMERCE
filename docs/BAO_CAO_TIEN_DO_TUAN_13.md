# BÁO CÁO TIẾN ĐỘ TUẦN 13 (07/12/2026 – 13/12/2026)

**Tên đề tài:** Nghiên cứu công nghệ MERN Stack và xây dựng website thương mại điện tử cho chuỗi cửa hàng thiết bị công nghệ.  
**Mô hình triển khai:** Nền tảng bán lẻ đa kênh Omnichannel Retail Platform (Storefront B2C, Web POS, Branch Portal, HQ Admin) theo kiến trúc Modular Monolith (Backend) và Feature-based Architecture (Frontend).  
**Nhóm thực hiện:**
- Nguyễn Quốc Bảo – 23110182
- Trần Nguyễn Castrol – 23110185

**Giảng viên hướng dẫn:** Nguyễn Hữu Trung  
**Link GitHub Repository:** [https://github.com/Castrol-2k5/MERN-TECH-ECOMMERCE.git](https://github.com/Castrol-2k5/MERN-TECH-ECOMMERCE.git)

---

## I. MỤC TIÊU TUẦN 13 & TỔNG QUAN CÔNG VIỆC

### 1. Mục tiêu trọng tâm Tuần 13
- **Kiểm toán & chuẩn hóa toàn diện Role Giám đốc Chuỗi / Trụ sở chính (`SUPER_ADMIN`):** Rà soát và nâng cấp toàn bộ các phân hệ quản trị cấp chuỗi (*Danh mục & Sản phẩm*, *Chi nhánh & RBAC*, *Nạp tồn đầu kỳ Day-0*, *Kho tổng & NCC/PO*, *Chuỗi cung ứng Min/Max & Điều chuyển ERP*, *Điều phối đơn B2C*, *Trung tâm điều hành HQ*, *Báo cáo Doanh thu & P&L*, *Nhật ký & Kiểm toán 5W1H*).
- **Hoàn thiện luồng đặt hàng Storefront B2C (`CUSTOMER`) gắn kết với Điều phối HQ:** Tách bạch luồng **Giao tận nơi (`DELIVERY`)** (tự động định tuyến ngầm theo tọa độ/tồn kho) và **Nhận tại cửa hàng (`CLICK_COLLECT`)** (đồng bộ Header & kiểm tra tồn kho đa SKU thực tế).

### 2. Những việc ĐÃ HOÀN THÀNH

#### A. Quản trị Danh mục, Chi nhánh, Nhân sự & Nạp tồn đầu kỳ (`8c9c105`, `14c843e`, `cf61132`)
- **Danh mục & Sản phẩm (`AdminProductsPage`):** Khóa tham số `includeInactive` chỉ dành cho `SUPER_ADMIN`, chuẩn hóa phân trang và modal sản phẩm.
- **Chi nhánh & Phân quyền RBAC (`AdminBranchesUsersPage`):** Bổ sung cơ sở doanh thu tham chiếu khi đặt chỉ tiêu tháng cho chi nhánh, tự định vị GPS qua Nominatim kèm link Google Maps, kiểm soát an toàn chuyển chi nhánh nhân sự và đổi mật khẩu nhanh.
- **Nạp tồn đầu kỳ Day-0 (`SerialImportPage`):** Chặn nạp tồn đầu kỳ vào chi nhánh đã ngừng hoạt động (`isActive: false`) và tải đầy đủ danh sách sản phẩm/serial.

#### B. Kho Tổng, Nhà cung cấp & Chuỗi cung ứng 3 bước ERP (`03ebb5e`, `9bf915e`, `f9c3c09`, `358bde7`)
- **Kho Tổng & NCC (`HqProcurementPage`):** Bổ sung badge cảnh báo hạn công nợ PO, bộ lọc danh mục N cấp khi tạo PO, nút nạp nhanh hàng sắp hết, sinh mã Serial mẫu phục vụ kiểm thử và ghi đầy đủ `AuditLog`.
- **Chuỗi cung ứng Min/Max (`HqSupplyChainPage` & `StockTransferPage`):**
  - Chặn tạo trùng lệnh cấp hàng khi đang có phiếu `PENDING_PICK` / `IN_TRANSIT`, hỗ trợ **cấp hàng gộp Multi-SKU (`replenish-batch`)**, bổ sung bộ lọc + phân trang cho cả 3 tab và đồng bộ Seed Min/Max.
  - Nâng cấp **quy trình ERP 3 bước (`PENDING_PICK` -> Kho nguồn quét Serial xuất kho `PATCH /inventory/transfers/:id/dispatch` -> `IN_TRANSIT` -> Kho đích nhận `COMPLETED`)** kèm Modal Xem trước & Xác nhận trước khi điều phối.
  - Hợp nhất 1 dropdown lọc chi nhánh duy nhất trên `BranchInventoryPage`, tách rõ 2 chế độ **Toàn chuỗi** vs **Theo chi nhánh** cho `SUPER_ADMIN`, bổ sung KPI `PENDING_PICK` và ô tìm kiếm/lọc trạng thái.

#### C. Luồng Storefront Checkout & Điều phối Đơn B2C (`199bf00`, `8305401`, `c395db7`, `5f70cc1`)
- **Storefront & Checkout (`StorefrontLayout`, `MultiBranchStockBox`, `CheckoutPage`):**
  - Tự động chọn showroom gần GPS nhất khi khách vào web lần đầu chưa chọn tay; ẩn Kho Trung Tâm (`BR-HQ`) khỏi khối Tồn kho Showroom.
  - Chọn nhanh từ **Sổ địa chỉ đã lưu** trong hồ sơ khách hàng; gọi ngầm Nominatim (debounce, non-blocking) và **cache tọa độ `lat, lng`** lên `User.addresses` & `Order.customerInfo`.
  - **Giao tận nơi (`DELIVERY`):** Backend `createB2cOrder` tự động định tuyến ngầm theo khoảng cách Haversine gần nhất + đủ tồn kho toàn bộ giỏ hàng (fallback cuối về `BR-HQ`).
  - **Nhận tại cửa hàng (`CLICK_COLLECT`):** Bỏ huy hiệu `"Có sẵn hàng"` gắn cứng, kiểm tra tồn kho thật cho mọi SKU trong giỏ, giữ chi nhánh Header nếu đủ hàng hoặc tự chuyển sang showroom gần nhất còn hàng kèm thông báo rõ cho khách.
- **Điều phối Đơn B2C (`OrderDispatchPage`, `B2COrderDispatchTable`, `BranchAllocationModal`):**
  - Vá lỗ hổng `allocateOrder` chặn `409 PRODUCT_OUT_OF_STOCK` khi chi nhánh đích chưa có bản ghi `BranchInventory`; chặn `400` không cho điều phối đơn `CLICK_COLLECT`.
  - Chuyển sang **phân trang server-side** kèm `summary` KPI toàn chuỗi, loại bỏ đơn `COMPLETED` khỏi hàng đợi tác nghiệp, bổ sung Modal Chi tiết đơn hàng, hiển thị tải đơn đang xử lý (`branchLoads`) + khoảng cách thực tế khi đổi chi nhánh, và gắn nhãn ưu tiên **`Chưa định vị • Cần kiểm tra ĐC`** / **`Đã tối ưu vị trí`**.

#### D. Trung tâm Điều hành HQ, Báo cáo Doanh thu P&L & Nhật ký Kiểm toán (`28f7dfb`, `9d6ae4c`, `369500c`, `ab656b0`)
- **Trung tâm Điều hành HQ (`HqCommandCenterPage`):** Thống nhất công thức doanh thu thực nhận (**Hướng A:** đơn `COMPLETED` / `PARTIALLY_RETURNED` hoặc `paymentStatus: PAID` chưa hủy/trả), ẩn `BR-HQ` khỏi bảng doanh thu chi nhánh và thêm fallback `QUEUE_CONFIG.NORMAL`.
- **Báo cáo Doanh thu & P&L (`AdminAnalyticsPage`):** Đồng bộ công thức doanh thu Hướng A giữa `P&L` và `BI Analytics`, mặc định lọc theo **Tháng hiện tại (`MONTH`)** để tối ưu hiệu năng khi dữ liệu lớn, tự động áp dụng khi đổi bộ lọc (bỏ nút `Áp dụng`), ẩn `BR-HQ` khỏi bộ lọc bán lẻ và gỡ tab chuyển thừa `Kế Hoạch Nhập Hàng` (giữ nguyên tab `DEMAND` chuẩn ERP trong `HqSupplyChainPage`).
- **Nhật ký & Kiểm toán 5W1H (`AuditTrailPage`):** Debounce tìm kiếm `300ms`, reset trang khi bấm `X` xóa tìm kiếm, chuẩn hóa `startDate` `00:00:00` giờ local và tối ưu dark-mode cho input ngày.

### 3. Những việc CẦN LÀM TIẾP THEO
- **Push nhánh `feat/super-admin-audit` lên GitHub** và tạo Pull Request merge vào `main`.
- **Rà soát tổng thể & chạy lại toàn bộ Test Suite / Demo kịch bản End-to-End** cho cả 4 vai trò (`CUSTOMER`, `STAFF`, `BRANCH_MANAGER`, `SUPER_ADMIN`) phục vụ nghiệm thu đồ án.

---

## II. KẾT QUẢ THỰC HIỆN CHI TIẾT & MINH CHỨNG (ATTACH EVIDENCE)

### 1. Chuỗi Commit trên nhánh `feat/super-admin-audit`

| Mã Commit | Nội dung Công việc (Commit Message) | Phạm vi Tác động |
|---|---|---|
| `8c9c105` | `feat(admin-catalog): lock includeInactive to SUPER_ADMIN & fix AdminProductsPage pagination/modal` | Danh mục & Sản phẩm |
| `14c843e` | `feat(admin-rbac): add branch revenue benchmark, GPS geocode/Maps link, branch transfer safety & quick password reset` | Chi nhánh & Nhân sự RBAC |
| `cf61132` | `feat(admin-import): block Day-0 import on inactive branches & load all serials/products` | Nạp tồn đầu kỳ Day-0 |
| `03ebb5e` | `feat(admin-procurement): add PO due badges, category filter, low-stock loader, sample serial generator & audit logs` | Kho tổng, NCC & PO |
| `9bf915e` | `feat(hq-supply-chain): add IN_TRANSIT guard, batch Multi-SKU replenish, 3-tab filters/pagination & Min/Max seed sync` | Chuỗi cung ứng Min/Max |
| `f9c3c09` | `feat(hq-supply-chain): add PENDING_PICK 3-step serial dispatch flow and preview modal` | Điều chuyển kho 3 bước ERP |
| `358bde7` | `feat(stock-transfer): unify branch scope filter, chain-wide view, search & PENDING_PICK KPI` | Hợp nhất lọc & xem Điều chuyển kho |
| `199bf00` | `feat(order-dispatch): add server pagination, Multi-SKU stock & CLICK_COLLECT guards` | Điều phối đơn B2C & Guard |
| `8305401` | `feat(checkout): add silent DELIVERY routing, GPS auto-branch & real CLICK_COLLECT stock` | Checkout & Định tuyến ngầm |
| `c395db7` | `feat(dispatch): add cached geocode routing, order detail modal, branch load & priority badges` | Cache tọa độ & Ưu tiên điều phối |
| `5f70cc1` | `feat(dispatch): exclude COMPLETED orders from active B2C dispatch queue` | Hàng đợi Điều phối tinh gọn |
| `28f7dfb` | `feat(hq-command): align revenue to Option A, hide HQ from snapshot & add severity fallback` | Trung tâm Điều hành HQ |
| `9d6ae4c` | `feat(analytics): unify Option A revenue, auto-apply filters, default MONTH & hide HQ` | Báo cáo Doanh thu & P&L |
| `369500c` | `fix(audit-trail): debounce search, reset page on clear, align local startDate & dark calendar` | Nhật ký Kiểm toán 5W1H |
| `ab656b0` | `chore(analytics): remove redundant demand-plan tab link from AdminAnalyticsPage` | Dọn tab thừa trên Báo cáo |

### 2. Ma trận Kết quả Kiểm thử Tự động Backend (8/8 Suites Cốt lõi Tuần 13)

| Nhóm Kiểm thử (Test Suite) | Số Test Cases | Kết quả | Nội dung Nghiệp vụ Đã Kiểm chứng |
|---|---|---|---|
| `tests/integration/order-flow.test.js` | 38 / 38 passed | **PASS** | POS checkout, B2C checkout, định tuyến ngầm `DELIVERY`, race condition, Click & Collect, đổi/trả hàng |
| `tests/integration/inventory.test.js` | 19 / 19 passed | **PASS** | Tồn kho, điều chỉnh OCC, bulk import, chuyển kho Multi-SKU, hủy phiếu & giải trình sai lệch |
| `tests/integration/audit-trail.test.js` | 6 / 6 passed | **PASS** | RBAC Audit Log, snapshot Before/After, ca POS, tính bất biến & lọc ngày/hành vi |
| `tests/integration/order-dispatch.test.js` | 3 / 3 passed | **PASS** | Chặn `allocate` thiếu tồn kho (`409`), chặn `CLICK_COLLECT` (`400`), gán Serial `dispatch` |
| `tests/integration/hq-command-center.test.js` | 3 / 3 passed | **PASS** | RBAC Command Center, doanh thu Option A, hàng đợi `queues` & ẩn HQ khỏi `branchSnapshot` |
| `tests/integration/hq-supply-chain.test.js` | 2 / 2 passed | **PASS** | Chuỗi cung ứng Min/Max, luân chuyển chéo & quy trình `PENDING_PICK` -> `dispatch` Serial |
| `tests/integration/analytics.test.js` | 1 / 1 passed | **PASS** | API `GET /api/v1/analytics/overview` trả đầy đủ KPIs, biểu đồ và top sản phẩm |
| `tests/integration/seed-script.test.js` | 1 / 1 passed | **PASS** | Smoke test Seed 3 tầng (`BR-HQ`, `BR-Q1`, `BR-TDUC`) & đồng bộ công nợ/hàng đợi HQ |
| **TỔNG CỘNG (8/8 Suites)** | **73 / 73 passed** | **100% PASS** | Chạy toàn bộ 8 suites sau commit cuối cùng (`76.444 s`) |

### 3. Kết quả Frontend Production Build & ESLint
- **Frontend Production Build (`npm --prefix code/client run build`):** Thành công (`vite v8.3.0`, `2683 modules transformed`, `✓ built in 1.09s`, 0 lỗi biên dịch).
- **ESLint:** Đạt **0 errors, 0 warnings** trên toàn bộ các file Client & Server được chỉnh sửa trong tuần.

---

## III. 🤖 NHẬT KÝ LÀM CHỦ AI (AI USAGE LOG - TC2.3)

### 📌 Trường hợp 1: Phát hiện lỗ hổng `allocateOrder` bỏ qua kiểm tra tồn kho khi chi nhánh đích chưa có bản ghi `BranchInventory`
- **Bối cảnh:** Khi kiểm toán `OrderService.allocateOrder` (`PATCH /api/v1/orders/:id/allocate`), code cũ bọc logic trừ kho trong khối `if (targetInv) { ... }`.
- **Rủi ro thực tế:** Nếu chi nhánh đích chưa từng nhập SKU đó (`targetInv === null`), hệ thống im lặng bỏ qua bước trừ kho, vẫn chuyển đơn sang chi nhánh không có máy và hoàn tồn kho về chi nhánh cũ.
- **Refactoring của sinh viên:** Bổ sung kiểm tra `if (!targetInv) throw AppError(..., 409, 'PRODUCT_OUT_OF_STOCK')`, kiểm tra đủ tồn kho cho cả đơn Multi-SKU trên `OrderDispatchPage`, chặn `allocateOrder` đối với đơn `CLICK_COLLECT` (`400`), và cập nhật `order-dispatch.test.js` kiểm chứng cả 2 ràng buộc này.

### 📌 Trường hợp 2: Phát hiện huy hiệu `"Có sẵn hàng"` gắn cứng và tách biệt luồng `DELIVERY` vs `CLICK_COLLECT`
- **Bối cảnh:** Tại `CheckoutPage.jsx`, danh sách chi nhánh `CLICK_COLLECT` gắn cứng nhãn `"Có sẵn hàng"` cho mọi showroom mà không kiểm tra tồn kho thực tế; đồng thời đơn `DELIVERY` lại phụ thuộc vào chi nhánh khách chọn trên Header.
- **Rủi ro thực tế:** Khách chọn `CLICK_COLLECT` bấm vào showroom hết hàng mới báo lỗi, còn khách đặt `DELIVERY` bị báo hết hàng oan dù showroom khác hoặc Kho Trung Tâm (`BR-HQ`) vẫn còn máy.
- **Refactoring của sinh viên:** Tách bạch 2 luồng: (1) `DELIVERY` gọi ngầm Nominatim có cache `lat, lng` lên `User.addresses` & `Order.customerInfo` để Backend tự định tuyến Haversine tới kho gần nhất đủ hàng (fallback cuối về `BR-HQ`); (2) `CLICK_COLLECT` kiểm tra tồn kho thật toàn bộ giỏ hàng, ưu tiên giữ chi nhánh Header nếu đủ hàng và chỉ thông báo đổi chi nhánh khi nơi đó hết hàng.

### 📌 Trường hợp 3: Thống nhất công thức Doanh thu Hướng A & sửa lệch kỳ `Toàn bộ lịch sử` giữa P&L và BI
- **Bối cảnh:** Khi đối chiếu `HqCommandCenterPage`, `AdminAnalyticsPage` (`hqFinance.service.js`) và `analytics.service.js`, phát hiện 2 sai lệch: (1) P&L tính cả đơn COD chưa giao xong, trong khi BI chỉ tính đơn `PAID`; (2) Mặc định `Toàn bộ lịch sử` ở Frontend làm P&L cắt về 30 ngày trong khi BI lấy toàn bộ lịch sử.
- **Refactoring của sinh viên:** Thống nhất cả 3 phân hệ theo **Hướng A** (`COMPLETED` / `PARTIALLY_RETURNED` hoặc `paymentStatus: PAID` chưa hủy/trả), chuyển mặc định `AdminAnalyticsPage` sang **Tháng hiện tại (`MONTH`)** để tránh query nặng khi dữ liệu lớn, tự động áp dụng khi đổi bộ lọc và ẩn Kho Trung Tâm (`BR-HQ`) khỏi bộ lọc/bảng bán lẻ.

---

## IV. BẢNG ĐỐI CHIẾU TIÊU CHÍ RUBRIC KHOA CNTT (TỰ ĐÁNH GIÁ)

| Tiêu chí | Mô tả Đánh giá Mức Xuất sắc | Minh chứng Thực tế Tuần 13 | Trạng thái |
|---|---|---|---|
| **TC2.1 - Thực thi Kế hoạch & Scope** | Hoàn thành kiểm toán toàn diện `SUPER_ADMIN` và đồng bộ luồng B2C `CUSTOMER`. | Hoàn tất 100% các phân hệ HQ, Chuỗi cung ứng 3 bước, Điều phối B2C, BI/P&L và Audit Trail. | **Đạt** |
| **TC2.2 - Chất lượng Kiến trúc & Code** | Khép kín phân quyền RBAC, xử lý tồn kho atomic, định tuyến Haversine & cache tọa độ. | Vá lỗ hổng `targetInv`, tách `DELIVERY` vs `CLICK_COLLECT`, thống nhất công thức doanh thu Hướng A. | **Đạt** |
| **TC2.3 - Làm chủ AI (AI Mastery)** | Chủ động phản biện, phát hiện lỗ hổng nghiệp vụ và đánh đổi kiến trúc hợp lý. | 3 Case Study thực tế trong Mục III (`allocateOrder`, `DELIVERY`/`CLICK_COLLECT`, Đồng bộ P&L/BI). | **Đạt** |
| **TC2.4 - Kiểm thử & Độ tin cậy** | Toàn bộ integration tests trọng tâm, ESLint và production build đều pass 100%. | 8/8 suites (**73/73 tests PASSED** trong `76.444s`), ESLint **0 errors**, Vite build (`2683 modules`, `1.09s`). | **Đạt** |
| **TC2.5 - Quản trị Phiên bản (Git)** | Lịch sử commit sạch sẽ, tách bạch theo từng phân hệ trên nhánh riêng. | 15 commits chuẩn Conventional Commits trên nhánh `feat/super-admin-audit`. | **Đạt** |
| **TC2.6 - Đóng gói & Tài liệu** | Đầy đủ báo cáo tiến độ Tuần 13 đối chiếu số liệu & commit thực tế. | `docs/BAO_CAO_TIEN_DO_TUAN_13.md`. | **Đạt** |
