# TÀI LIỆU LUỒNG NGHIỆP VỤ CHI TIẾT — ROLE QUẢN TRỊ TỔNG (`SUPER_ADMIN`)

**Hệ thống:** TechOne Omnichannel Retail Platform (MERN Stack)  
**Phạm vi:** Toàn bộ các phân hệ điều hành chuỗi, tài chính HQ, chuỗi cung ứng, dữ liệu nền (Master Data) & giám sát chi nhánh của `SUPER_ADMIN`  
**Cập nhật lần cuối:** 14/12/2026

---

## Mục Lục Kiểm Toán Nghiệp Vụ (Theo 4 Nhóm Sidebar Portal)

1. **Chương 1 – Trung Tâm Điều Hành HQ (`/portal/hq/command-center`)** *(Nhóm Điều hành & Báo cáo)*
2. **Chương 2 – Báo Cáo Doanh Thu & Lãi Lỗ (`/portal/admin/analytics`)** *(Nhóm Điều hành & Báo cáo)*
3. **Chương 3 – Đối Soát Liên Chi Nhánh (`/portal/settlements`)** *(Nhóm Điều hành & Báo cáo)*
4. **Chương 4 – Nhật Ký Hệ Thống & Kiểm Toán 5W1H (`/portal/admin/audit-logs`)** *(Nhóm Điều hành & Báo cáo)*
5. **Chương 5 – Kho Tổng & Nhà Cung Cấp (`/portal/hq/procurement`)** *(Nhóm Kho tổng & Chuỗi cung ứng)*
6. **Chương 6 – Điều Phối & Dự Báo Hàng (`/portal/hq/supply-chain`)** *(Nhóm Kho tổng & Chuỗi cung ứng)*
7. **Chương 7 – Điều Phối Đơn Online B2C (`/portal/admin/orders-dispatch`)** *(Nhóm Kho tổng & Chuỗi cung ứng)*
8. **Chương 8 – Danh Mục Sản Phẩm (`/portal/admin/products`)** *(Nhóm Danh mục & Hệ thống)*
9. **Chương 9 – Chi Nhánh & Phân Quyền (`/portal/admin/branches-rbac`)** *(Nhóm Danh mục & Hệ thống)*
10. **Chương 10 – Nhập Tồn Kho Excel & Đúc Serial (`/portal/admin/import-serials`)** *(Nhóm Danh mục & Hệ thống)*
11. **Chương 11 – Giám Sát Chi Nhánh (4 mục) & Đặc Quyền Duyệt Tối Cao (`EXECUTIVE`)** *(Nhóm Giám sát chi nhánh)*
12. **Chương 12 (Phụ Lục) – Chuẩn Hóa UX/UI Portal, Bảng Mã Lỗi RBAC & Dữ Liệu Seed Kiểm Chứng**

---

## CHƯƠNG 1: TRUNG TÂM ĐIỀU HÀNH HQ (`/portal/hq/command-center`)

Trang mặc định ngay khi `SUPER_ADMIN` đăng nhập vào `/portal` (`PortalIndexRedirect` -> `/portal/hq/command-center`, component `HqCommandCenterPage.jsx`). Đây là bảng điều khiển hợp nhất toàn bộ cảnh báo đỏ (Red Alert), hàng đợi chờ HQ ra quyết định và chỉ số sức khỏe toàn chuỗi.

### 1.1. Sơ đồ luồng Điều hành HQ

```mermaid
flowchart TD
    LOGIN["SUPER_ADMIN đăng nhập /portal"] --> CMD["Trung Tâm Điều Hành HQ (/portal/hq/command-center)"]
    CMD -->|GET /api/v1/hq/command-center| AGG["Tổng hợp Hàng đợi & KPI toàn chuỗi"]

    AGG --> Q1["Yêu cầu cấp hàng PENDING"]
    AGG --> Q2["Phê duyệt điều hành EXECUTIVE PENDING"]
    AGG --> Q3["Đối soát liên CN: PENDING_CLEARING / Khiếu nại"]
    AGG --> Q4["Ca POS lệch quỹ UNRESOLVED / Khiếu nại CRITICAL"]
    AGG --> Q5["Đơn Online B2C cần ưu tiên điều phối"]

    Q1 -->|Điều hướng 1 click| SC["/portal/inventory?tab=requests"]
    Q2 -->|Điều hướng 1 click| APV["/portal/manager/approvals"]
    Q3 -->|Điều hướng 1 click| STL["/portal/settlements"]
    Q4 -->|Điều hướng 1 click| SHF["/portal/shifts hoặc /portal/branch/complaints"]
    Q5 -->|Điều hướng 1 click| DSP["/portal/admin/orders-dispatch"]
```

### 1.2. Các thành phần nghiệp vụ & API
- **4 Thẻ KPI Tóm Tắt Trọng Tâm:**
  1. `Tổng việc chờ HQ` (`summary.pendingHqActions`): Tổng số đầu việc đang chờ HQ xử lý.
  2. `Yêu cầu cấp hàng` (`summary.pendingTransferRequests`): Số phiếu `TransferRequest` trạng thái `PENDING`.
  3. `Phê duyệt điều hành` (`summary.pendingExecutiveApprovals`): Số yêu cầu cấp `EXECUTIVE` (`> 5.000.000đ` OPEX hoặc `> 20.000.000đ` hoàn tiền) đang `PENDING`.
  4. `Đối soát cần xử lý` (`pendingClearing + flaggedDiscrepancies`): Phiếu `InterBranchSettlement` chờ tất toán hoặc bị chi nhánh báo sai lệch.
- **Nguyên tắc Doanh thu trên Command Center:** Chỉ hạch toán trên các đơn `COMPLETED` (không cộng gộp đơn `PENDING` / `SHIPPING` / `READY_FOR_PICKUP` để tránh ghi nhận doanh thu ảo từ đơn chưa thu tiền COD hoặc có thể hủy).
- **Endpoint:** `GET /api/v1/hq/command-center` (khóa cứng `authorize(USER_ROLES.SUPER_ADMIN)`).

---

## CHƯƠNG 2: BÁO CÁO DOANH THU & LÃI LỖ (`/portal/admin/analytics`)

Phân hệ hạch toán Lãi/Lỗ hợp nhất (Consolidated P&L) và hiệu suất từng showroom (`AdminAnalyticsPage.jsx`), hỗ trợ ra quyết định tài chính toàn chuỗi.

### 2.1. Sơ đồ luồng hạch toán P&L Hợp nhất

```mermaid
flowchart LR
    ORD["Order COMPLETED (POS + B2C)"] -->|Doanh thu thuần = totalAmount - refundedAmount| REV["Net Revenue"]
    ORD -->|keptQuantity x items.costPrice| COGS["Giá vốn hàng bán (COGS)"]
    REV --> GP["Lợi nhuận gộp = Net Revenue - COGS"]
    COGS --> GP

    EXP["BranchExpense APPROVED"] --> OPEX["Tổng OPEX"]
    SHF["PosShift cashVouchers OUT (isOpex != false)"] --> OPEX
    COM["Hoa hồng nhân viên theo doanh số"] --> COMM["Tổng Hoa hồng"]

    GP --> NP["Lợi nhuận ròng (ước tính) = Lợi nhuận gộp - OPEX - Hoa hồng"]
    OPEX --> NP
    COMM --> NP
```

### 2.2. Quy tắc nghiệp vụ chuẩn hóa
- **4 Thẻ KPI Tài chính:** `Doanh thu thuần`, `Lợi nhuận gộp`, `OPEX + Hoa hồng`, `Lợi nhuận ròng (ước tính)`.
- **Loại bỏ Kho Tổng (`BR-HQ`) khỏi bảng hiệu suất bán lẻ:** `BR-HQ` là kho trung tâm lưu trữ và điều phối (`isHeadquarter: true`, `isWarehouse: true`), không trực tiếp bán lẻ POS/Showroom nên không bị tính KPI doanh số bán lẻ gây nhiễu bảng xếp hạng showroom.
- **Bộ lọc áp dụng tức thì (Instant Filter):**
  - Chọn **Chi nhánh** (linh hoạt theo danh sách chi nhánh thực tế từ DB, không hardcode 3 chi nhánh cố định).
  - Chọn **Kỳ báo cáo** (`Tháng`, `Quý`, `Năm`, `Khoảng ngày` hoặc `Toàn bộ lịch sử`) — tự động tải lại báo cáo ngay khi đổi bộ lọc, loại bỏ nút `Áp dụng` rườm rà.
- **Tách bạch chức năng tạo phiếu chi OPEX:** Mục tạo/duyệt phiếu chi OPEX được đặt tại `/portal/shifts` (`Ca, Quỹ & Chi Phí (OPEX)`), không để lẫn trong trang Báo cáo Doanh thu & Lãi Lỗ.
- **Endpoints:**
  - `GET /api/v1/hq/finance/pnl` (tổng hợp P&L theo kỳ & chi nhánh)
  - `GET /api/v1/hq/finance/pnl/branch-details` (xổ chi tiết từng cấu phần P&L của 1 chi nhánh)
  - `GET /api/v1/analytics/overview` (chỉ số tổng quan BI & doanh thu theo chi nhánh)

---

## CHƯƠNG 3: ĐỐI SOÁT LIÊN CHI NHÁNH (`/portal/settlements`)

Khi đơn hàng B2C Online được thanh toán về tài khoản tập trung của HQ nhưng được giao xuất từ kho của một chi nhánh bán lẻ (giao hộ / Click & Collect thanh toán online), HQ phải hạch toán và chuyển khoản bù trừ lại cho chi nhánh thực hiện (`InterBranchSettlementPage.jsx`).

### 3.1. Sơ đồ luồng Đối soát & Xử lý Sai lệch

```mermaid
flowchart TD
    ORD["Đơn B2C COMPLETED xuất từ Showroom"] -->|Hệ thống sinh phiếu| STL["InterBranchSettlement (PENDING_CLEARING)"]
    STL -->|"totalPayableToBranch = cogsAmount + 3% fulfillmentFee"| HQ{"SUPER_ADMIN đối soát"}

    HQ -->|Tất toán đơn lẻ| S1["POST /settlements/:id/settle -> SETTLED (kèm mã GD ngân hàng)"]
    HQ -->|Tất toán theo lô| S2["POST /settlements/batch-settle -> SETTLED hàng loạt"]

    S1 -->|Chi nhánh báo chưa nhận đủ tiền| DISC["discrepancyReport.isFlagged = true"]
    DISC -->|SUPER_ADMIN rà soát & xử lý| RES["PATCH /settlements/:id/resolve-discrepancy"]
```

### 3.2. Đặc quyền `SUPER_ADMIN` vs `BRANCH_MANAGER` & API
- **`BRANCH_MANAGER`:** Chỉ được xem phiếu đối soát thuộc chi nhánh mình và gửi cờ báo sai lệch (`discrepancyReport`) nếu chưa nhận được tiền bù trừ.
- **`SUPER_ADMIN`:** Xem toàn chuỗi, thực hiện chuyển khoản bù trừ và xác nhận tất toán:
  - `GET /api/v1/settlements` — Danh sách phiếu đối soát (lọc theo chi nhánh, trạng thái `PENDING_CLEARING`/`SETTLED`, cờ sai lệch).
  - `POST /api/v1/settlements/:id/settle` — Tất toán 1 phiếu kèm `bankTransferRef`.
  - `POST /api/v1/settlements/batch-settle` — Tất toán gộp nhiều phiếu đã chọn trong 1 lần chuyển khoản.
  - `PATCH /api/v1/settlements/:id/resolve-discrepancy` — Khép kín khiếu nại sai lệch từ chi nhánh.
- **Bất biến dữ liệu (`INV-08`):** Mọi `InterBranchSettlement` chỉ được phép tham chiếu tới đơn `B2C_ONLINE` đã đạt trạng thái `COMPLETED`.

---

## CHƯƠNG 4: NHẬT KÝ HỆ THỐNG & KIỂM TOÁN 5W1H (`/portal/admin/audit-logs`)

Phân hệ giám sát an ninh, truy vết toàn bộ thao tác nhạy cảm trên toàn hệ thống theo chuẩn **5W1H** (*Who, What, When, Where, Why, How* — `AuditTrailPage.jsx`).

### 4.1. Các chỉ số KPI & Bộ lọc Kiểm toán
- **5 Thẻ KPI Trọng tâm:**
  1. `Hoạt động hôm nay` — Tổng sự kiện nhạy cảm ghi nhận trong ngày.
  2. `Cảnh báo rủi ro cao` — Sự kiện mức `CRITICAL` cần rà soát ngay.
  3. `Lỗi & Đăng nhập sai` — Thao tác `FAILURE` hoặc sai mật khẩu / tài khoản bị khóa.
  4. `Điều chỉnh tồn kho` — Lệnh `STOCK_ADJUST` tăng/giảm tồn thực tế.
  5. `Lệch két tiền ca POS` — Ca thu ngân chốt có chênh lệch tiền mặt.
- **Bộ lọc đa chiều (có ô tìm kiếm hoạt động thực tế):**
  - Tìm kiếm theo tên nhân sự, email, mã chứng từ (`orderCode`, `transferCode`, SKU), giải trình/ghi chú.
  - Lọc theo **Chi nhánh người thao tác**, **Hành vi (`action`)**, **Mức độ (`INFO` / `WARNING` / `CRITICAL`)**, và **Khoảng ngày**.
- **Chi tiết & Timeline:**
  - Click trực tiếp vào dòng để xổ chi tiết `before / after / diff` và thông tin ngữ cảnh (`ipAddress`, `reason`, `notes`).
  - Nút **Xuất CSV** xuất đúng tập bản ghi đang lọc (`GET /api/v1/audit-logs`).
- **Endpoints (chỉ `SUPER_ADMIN`):**
  - `GET /api/v1/audit-logs`
  - `GET /api/v1/audit-logs/stats`
  - `GET /api/v1/audit-logs/:id`
  - `GET /api/v1/audit-logs/entity/:model/:entityId` (xem dòng thời gian biến động của riêng 1 thực thể).

---

## CHƯƠNG 5: KHO TỔNG & NHÀ CUNG CẤP (`/portal/hq/procurement`)

Quản lý toàn bộ vòng đời mua hàng từ Nhà cung cấp (NCC) nhập về Kho Tổng (`BR-HQ`), đúc mã Serial/IMEI gốc và theo dõi công nợ phải trả NCC (`HqProcurementPage.jsx`).

### 5.1. Sơ đồ luồng Nhập hàng NCC & Công nợ (`INV-04`)

```mermaid
flowchart TD
    V["Nhà cung cấp (Vendor)"] --> PO["Tạo Đơn đặt hàng PO (DRAFT / ORDERED)"]
    PO -->|Hàng về Kho Tổng BR-HQ| REC["POST /procurement/purchase-orders/:id/receive"]
    REC -->|Sản phẩm quản lý Serial| SN["Đúc Serial IN_STOCK tại BR-HQ"]
    REC -->|Cộng tồn Kho Tổng| INV["+BranchInventory (BR-HQ)"]
    REC -->|Cập nhật trạng thái| ST{Nhận đủ?}
    ST -->|Một phần| PART["PARTIAL_RECEIVED (+receivedTotalAmount)"]
    ST -->|Đủ| FULL["RECEIVED (+receivedTotalAmount)"]

    PART --> PAY["POST /procurement/vendors/:id/payments"]
    FULL --> PAY
    PAY --> DEBT["Vendor.outstandingDebt = totalPurchased - totalPaid"]
```

### 5.2. Quy tắc nghiệp vụ & Bất biến
- **Quản lý NCC:** Hỗ trợ lọc `Chỉ NCC còn công nợ` dựa trên `vendor.outstandingDebt > 0`, hỗ trợ tạo mới/cập nhật/ngừng hợp tác (`isActive: false`, VD: `NPP-OLD`).
- **Nhận hàng 1 phần hoặc toàn phần:** Hỗ trợ nhập danh sách Serial/IMEI theo từng dòng SKU của PO (hoặc tự sinh/nhập số lượng với phụ kiện không quản lý Serial); tự động cộng `BranchInventory` của `BR-HQ`.
- **Bất biến Công nợ (`INV-04`):** Trên mọi `Vendor`, luôn đảm bảo:
  - `totalPurchased = Σ(receivedTotalAmount)` của các PO không bị `CANCELLED`.
  - `totalPaid = Σ(paidAmount)` của các PO không bị `CANCELLED`.
  - `outstandingDebt = totalPurchased - totalPaid`.
- **Endpoints (chỉ `SUPER_ADMIN`):**
  - `GET /api/v1/procurement/vendors`, `POST /vendors`, `PUT /vendors/:id`, `POST /vendors/:id/payments`
  - `GET /api/v1/procurement/purchase-orders`, `POST /purchase-orders`, `PATCH /purchase-orders/:id/status`, `POST /purchase-orders/:id/receive`

---

## CHƯƠNG 6: ĐIỀU PHỐI & DỰ BÁO HÀNG (`/portal/hq/supply-chain`)

Trung tâm tính toán gợi ý thông minh giúp `SUPER_ADMIN` cân bằng tồn kho toàn chuỗi mà không cần tự rà thủ công từng chi nhánh (`HqSupplyChainPage.jsx`).

### 6.1. Sơ đồ 4 Tab & Mối liên kết với Kho Chi nhánh

```mermaid
flowchart TD
    T3["Tab 3: Cấu hình Min/Max"] -->|PATCH /hq/supply-chain/thresholds| MM[(BranchInventory minStock / maxStock)]
    MM --> T1["Tab 1: Cấp hàng Tự động Min/Max"]
    T1 -->|1-Click hoặc Xuất gộp theo CN| TRF["Tạo StockTransfer (BR-HQ -> Showroom)"]

    AGE["Serial tồn > 30 ngày tại CN dư"] --> T2["Tab 2: Luân chuyển Tồn chậm > 30d"]
    T2 -->|POST /hq/supply-chain/rebalance| TRF

    DEM["Tốc độ bán & thiếu hụt toàn chuỗi"] --> T4["Tab 4: Kế hoạch nhập NCC"]
    T4 -->|Chọn SKU -> Chuyển sang tạo PO| PROC["/portal/hq/procurement (Xem trước & Chỉnh sửa PO)"]

    TRF --> BR["/portal/inventory?tab=transfers (2 đầu Xuất / Nhận kiểm đếm)"]
```

### 6.2. Chi tiết 4 Tab nghiệp vụ & Nguyên tắc tách phiếu
1. **Tab 1 — Cấp hàng Tự động Min/Max:**
   - Liệt kê các SKU tại showroom có `quantity < minStock` kèm số lượng khả dụng tại `BR-HQ` và đề xuất xuất bù lên `maxStock`.
   - Hỗ trợ **1-Click Chuyển Từ HQ** (`POST /api/v1/hq/supply-chain/replenish`) hoặc **Xuất gộp nhiều SKU đã chọn / Xuất gộp tất cả** (`POST /api/v1/hq/supply-chain/replenish-batch`).
   - **Quy tắc tách phiếu & phân trang:** Khi xuất gộp cho nhiều chi nhánh cùng lúc, hệ thống tự động gom nhóm và **tách thành từng phiếu `StockTransfer` riêng cho mỗi chi nhánh đích**. Toàn bộ bảng dữ liệu đều phân trang chuẩn hóa theo cấu hình số dòng/trang.
2. **Tab 2 — Luân chuyển Tồn chậm `> 30d`:**
   - Ghép cặp chi nhánh đang có hàng tồn lâu (`aging > 30 ngày`, chưa bán) sang chi nhánh khác đang thiếu định mức `minStock` (`GET /api/v1/hq/supply-chain/dead-stock-suggestions`).
   - Thực thi lệnh luân chuyển 1 chạm (`POST /api/v1/hq/supply-chain/rebalance`) để sinh phiếu `StockTransfer` giữa 2 showroom.
3. **Tab 3 — Cấu hình Min/Max:**
   - Thiết lập `minStock` và `maxStock` hàng loạt hoặc từng SKU theo chi nhánh (`PATCH /api/v1/hq/supply-chain/thresholds`), đảm bảo bất biến `INV-10` (`maxStock >= minStock`).
4. **Tab 4 — Kế hoạch nhập NCC (Demand Forecast):**
   - Phân tích tốc độ bán (sales velocity) & độ phủ tồn kho (`GET /api/v1/hq/bi/demand-forecast`).
   - Cho phép chuyển 1 hoặc nhiều SKU đề xuất sang `/portal/hq/procurement` dưới dạng **form xem trước PO** để `SUPER_ADMIN` chọn NCC và chỉnh sửa số lượng/giá nhập trước khi phát hành chính thức.
5. **Mối liên kết với `Tồn Kho Chi Nhánh -> Điều chuyển kho`:** Mọi lệnh cấp hàng hay luân chuyển từ màn hình này đều tạo bản ghi `StockTransfer` chuẩn hóa — quản lý chi nhánh đích (và chi nhánh nguồn đối với luân chuyển ngang) vẫn thực hiện kiểm đếm Serial & nhận hàng tại `/portal/inventory?tab=transfers`.

---

## CHƯƠNG 7: ĐIỀU PHỐI ĐƠN ONLINE B2C (`/portal/admin/orders-dispatch`)

Phân hệ điều phối đơn đặt hàng trực tuyến giao tận nơi (`OrderDispatchPage.jsx`). Đơn **Nhận tại cửa hàng (Click & Collect)** được khách chọn đích danh showroom còn hàng ngay lúc checkout nên **không đưa vào màn hình điều phối** để tránh nhiễu.

### 7.1. Sơ đồ luồng Gán chi nhánh tự động & Điều phối thủ công

```mermaid
flowchart TD
    CUS["Khách đặt đơn B2C Giao tận nơi"] --> GEO{"Có tọa độ địa chỉ giao hàng?"}
    GEO -->|Chưa có| NOM["Gọi ngầm Nominatim & lưu cache tọa độ cho địa chỉ"]
    GEO -->|Đã lưu| DIST["Tính khoảng cách tới các Showroom đủ hàng"]
    NOM -->|Lấy được tọa độ| DIST
    NOM -->|Không lấy được tọa độ| FALL["Fallback: Showroom đủ hàng hoặc Kho Tổng BR-HQ"]

    DIST -->|Gán tối ưu| OPT["Chi nhánh gần nhất & đủ hàng (Đã tối ưu)"]
    FALL -->|Chưa chắc gần nhất| SUB["Gán đủ hàng (Gợi ý ưu tiên điều phối)"]

    OPT --> DSP["/portal/admin/orders-dispatch (Phân trang + Xem chi tiết đơn)"]
    SUB --> DSP
    DSP -->|Trường hợp đặc biệt / Chuyển CN gần hơn| PATCH["PATCH /api/v1/orders/:id/allocate"]
```

### 7.2. Quy tắc nghiệp vụ & Dữ liệu hiển thị
- **Phạm vi đơn hàng:** Chỉ lấy các đơn B2C giao tận nơi đang ở trạng thái cần/chờ điều phối (không lẫn đơn Click & Collect hay đơn đã hoàn tất/hủy).
- **Nhãn gợi ý ưu tiên điều phối:** Giúp `SUPER_ADMIN` nhận diện ngay đơn nào đã tối ưu cả **Đủ hàng + Khoảng cách gần nhất**, và đơn nào nên ưu tiên xem xét lại (VD: địa chỉ chưa phân giải được tọa độ hoặc chi nhánh đang gán chưa phải gần nhất).
- **Thông tin hỗ trợ ra quyết định:** Hỗ trợ click vào dòng để xem chi tiết đơn hàng, danh sách sản phẩm, thông tin khách hàng, địa chỉ giao hàng thực tế và trạng thái đủ hàng của từng chi nhánh đích khi mở modal phân bổ (`PATCH /api/v1/orders/:id/allocate`).

---

## CHƯƠNG 8: DANH MỤC SẢN PHẨM (`/portal/admin/products`)

Quản lý toàn bộ dữ liệu gốc hàng hóa (`AdminProductsPage.jsx`) — nguồn dữ liệu chuẩn cho cả Storefront lẫn Web POS và Kho chuỗi.

- **Cây Danh mục N cấp (`Category`):** Hỗ trợ danh mục cha–con (`parentId`), bộ thuộc tính đặc trưng (`attributeKeys`) phục vụ bộ lọc thông số trên Storefront và trang so sánh sản phẩm.
- **Sản phẩm đa SKU (`Product`):**
  - Mỗi sản phẩm có thể chứa nhiều biến thể `skus[]` (màu sắc, dung lượng, mã `sku` duy nhất, `salePrice`, `costPrice`).
  - Cờ `isSerialManaged`: Phân tách nhóm **quản lý từng Serial/IMEI** (Laptop, Smartphone, Tablet, Màn hình, VGA, Tai nghe cao cấp) và nhóm **quản lý theo số lượng** (Chuột, Bàn phím phụ kiện).
  - Cờ `isActive`: Ẩn/hiện sản phẩm trên Storefront mà vẫn giữ toàn vẹn lịch sử hóa đơn/bảo hành cũ (VD: `MacBook Air M1 2020` có `isActive: false`).
  - Bảo mật giá vốn: `costPrice` chỉ trả về khi người dùng đã xác thực thuộc role nội bộ (không lộ ra API public cho khách hàng).
- **Endpoints:** `GET/POST/PUT/DELETE /api/v1/categories` và `/api/v1/products`, `POST /api/v1/products/upload-images`.

---

## CHƯƠNG 9: CHI NHÁNH & PHÂN QUYỀN (`/portal/admin/branches-rbac`)

Quản trị mạng lưới điểm bán và phân quyền nhân sự toàn hệ thống (`AdminBranchesUsersPage.jsx`).

- **Mạng lưới 5 Chi nhánh chuẩn hóa:**
  - **1 Kho Tổng HQ (`BR-HQ`):** `isHeadquarter: true, isWarehouse: true`, `monthlyRevenueTarget: 0`.
  - **4 Showroom bán lẻ 2 miền:** `BR-Q1` (Flagship Quận 1), `BR-TDUC` (Thủ Đức), `BR-TBINH` (Tân Bình), `BR-HN` (Cầu Giấy, Hà Nội — `region: HANOI`).
  - Mỗi chi nhánh lưu tọa độ GeoJSON `2dsphere` (phục vụ định vị khách hàng gần nhất & chấm công GPS `requireGpsCheckIn`, `checkInRadiusMeters`), thông tin thanh toán **VietQR** (`bankInfo`), và chỉ tiêu doanh thu tháng (`monthlyRevenueTarget`).
- **Phân quyền 4 vai trò RBAC:** `SUPER_ADMIN`, `BRANCH_MANAGER`, `STAFF`, `CUSTOMER`.
  - Bắt buộc gán `branchId` với `BRANCH_MANAGER` và `STAFF`.
  - Hỗ trợ khóa/mở tài khoản (`PATCH /api/v1/users/:id/status` — `isActive: false` chặn đăng nhập ngay lập tức và ghi `AuditLog`).
- **Endpoints:** `GET/POST/PUT/DELETE /api/v1/branches`, `GET/POST/PUT /api/v1/users`, `PATCH /api/v1/users/:id/status`.

---

## CHƯƠNG 10: NHẬP TỒN KHO EXCEL & ĐÚC SERIAL (`/portal/admin/import-serials`)

Phân hệ nhập nhanh hàng loạt mã Serial/IMEI hoặc tồn kho đầu kỳ từ file Excel/CSV (`SerialImportPage.jsx`).

- **Luồng xử lý:**
  1. Chọn chi nhánh nhập (`branchId`), sản phẩm & SKU.
  2. Tải lên hoặc dán danh sách Serial/IMEI từ Excel (chuẩn hóa viết hoa, lọc trùng trong danh sách).
  3. Hệ thống gọi `POST /api/v1/serials/import` kiểm tra trùng lặp `serialNumber` trên toàn hệ thống (`unique` index), đúc bản ghi `Serial` ở trạng thái `IN_STOCK` và cộng tương ứng vào `BranchInventory.quantity` (đảm bảo bất biến `INV-02`).

---

## CHƯƠNG 11: GIÁM SÁT CHI NHÁNH (4 MỤC) & ĐẶC QUYỀN DUYỆT TỐI CAO (`EXECUTIVE`)

Tại nhóm cuối Sidebar (`Giám sát chi nhánh`), `SUPER_ADMIN` được giữ lại đúng **4 phân hệ vận hành cốt lõi** (đã tinh gọn, loại bỏ các mục trùng lặp với menu Admin phía trên) để có thể can thiệp trực tiếp vào bất kỳ chi nhánh nào mà **không bị `scopeBranch` khóa cứng**:

1. **Tồn Kho Chi Nhánh (`/portal/inventory`):** Xem tồn kho, quầy kệ, lịch sử điều chuyển 5-in-1 của mọi chi nhánh trên 1 màn hình; có quyền hủy phiếu `IN_TRANSIT` hoặc báo hỏng/duyệt RMA.
2. **Đơn Hàng Chi Nhánh (`/portal/branch/orders`):** Tra cứu, lọc đơn POS & B2C theo từng chi nhánh, xử lý đơn kẹt hoặc hoàn/hủy ngoại lệ.
3. **Ca, Quỹ & Chi Phí OPEX (`/portal/shifts`):** Giám sát ca thu ngân đang mở/đã đóng, xử lý ca lệch tiền `UNRESOLVED`, đồng thời là nơi **tạo và duyệt phiếu chi vận hành OPEX** (`GET/POST /api/v1/hq/finance/expenses`). *(Thu ngân `STAFF` không có quyền tạo OPEX tại đây).*
4. **Phê Duyệt Yêu Cầu (`/portal/manager/approvals`):**
   - `BRANCH_MANAGER` chỉ duyệt được các yêu cầu cấp chi nhánh (`HIGH_VALUE_RETURN` `> 5tr`–`20tr`, `LARGE_CASH_OUT` `> 1tr`, `VOID_POS_ORDER`).
   - **`SUPER_ADMIN` giữ độc quyền duyệt cấp Tối cao (`APPROVAL_LEVELS.EXECUTIVE`):**
     - `EXECUTIVE_EXPENSE`: Phiếu chi OPEX vượt `5.000.000đ` (`APPROVAL_THRESHOLDS.EXECUTIVE_EXPENSE_VND`).
     - `EXECUTIVE_HIGH_REFUND`: Hoàn tiền giá trị cực lớn vượt `20.000.000đ` (`APPROVAL_THRESHOLDS.EXECUTIVE_HIGH_REFUND_VND`).

---

## CHƯƠNG 12 (PHỤ LỤC): CHUẨN HÓA UX/UI, MÃ LỖI RBAC & DỮ LIỆU SEED KIỂM CHỨNG

### 12.1. Quy chuẩn UX/UI thống nhất toàn Portal
- **Hành vi bảng & Chi tiết:** Hỗ trợ **Click trực tiếp vào dòng** để xem chi tiết (xổ inline với thông tin vừa/nhẹ hoặc mở Drawer/Modal với chi tiết nặng), không dùng nút `Xem chi tiết` rườm rà; mọi Modal/Drawer đều hỗ trợ **Click ra ngoài để đóng**.
- **Phân trang & Ngôn ngữ:** Tất cả bảng dữ liệu đều phân trang nhất quán theo giới hạn dòng/trang; loại bỏ từ viết tắt tối nghĩa trên nhãn cố định và giữ Sidebar gọn nhẹ không badge đếm số chật chội.

### 12.2. Bảng kiểm soát phân quyền & mã lỗi thường gặp

| Nghiệp vụ | Điều kiện / Ràng buộc | Mã lỗi / Kết quả |
| :--- | :--- | :--- |
| **Truy cập API HQ / Procurement / Audit / Dispatch** | Role khác `SUPER_ADMIN` (`BRANCH_MANAGER`, `STAFF`, `CUSTOMER`) | `403 FORBIDDEN` |
| **Duyệt yêu cầu cấp `EXECUTIVE`** | `BRANCH_MANAGER` cố tình duyệt yêu cầu vượt ngưỡng tối cao | `403 FORBIDDEN` |
| **Tất toán liên chi nhánh (`settle` / `batch-settle`)** | `BRANCH_MANAGER` tự bấm tất toán phiếu của mình | `403 FORBIDDEN` |
| **Điều chỉnh định mức Min/Max (`thresholds`)** | Đặt `maxStock < minStock` hoặc giá trị âm | `400 VALIDATION_ERROR` |
| **Import Serial Excel** | Có mã `serialNumber` đã tồn tại trong DB hoặc trùng trong file | `400` / `409 DUPLICATE_SERIAL` |

### 12.3. Tài khoản & Dữ liệu Seed 6 tầng kiểm chứng
Hệ thống sử dụng bộ Seed 6 tầng (`code/server/src/scripts/seed.js` + `01`→`05` + `verifySeedIntegrity.js`) kiểm định **12/12 bất biến (`INV-01` → `INV-12`)**:
- **Tài khoản test `SUPER_ADMIN`:** `admin@techstore.com` (mật khẩu chung toàn hệ thống seed: `123456`).
- **Quy mô dữ liệu chuẩn hóa:** `5` chi nhánh (`BR-HQ`, `BR-Q1`, `BR-TDUC`, `BR-TBINH`, `BR-HN`), `17` tài khoản (có `staff.locked@techstore.com` bị khóa), `26` sản phẩm (`38` SKU, có `RTX 4080` hết hàng và `MacBook Air M1` ẩn), `4` NCC (`3` active + `NPP-OLD` inactive), `6` PO, `7` `StockTransfer`, `6` `PosShift`, `29` `Order` (30 ngày), `5` `InterBranchSettlement`, `6` OPEX, `3` `ApprovalRequest`, `2` `TransferRequest`, `1` `RmaOutbound`, `1` `Stocktake`, `8` `WorkSchedule`, `5` `WarrantyTicket`, `4` `Complaint`, `3` `OrderReview`, `6` `AuditLog`.
- **Kiểm thử tự động đã pass:** `39 / 39` test suites (**`287 / 287` tests passed**), `npm run seed` đạt **12/12 invariants**.
