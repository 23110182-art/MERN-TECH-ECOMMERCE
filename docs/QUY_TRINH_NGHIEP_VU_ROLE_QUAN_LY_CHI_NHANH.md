# TÀI LIỆU LUỒNG NGHIỆP VỤ CHI TIẾT — ROLE QUẢN LÝ CHI NHÁNH (`BRANCH_MANAGER`)

**Hệ thống:** TechOne Omnichannel Retail Platform (MERN Stack)  
**Phạm vi:** Toàn bộ các phân hệ vận hành & quản trị của Quản lý Chi nhánh (`BRANCH_MANAGER`)  
**Cập nhật lần cuối:** 10/12/2026

---

## Mục Lục Kiểm Toán Nghiệp Vụ
1. **Chương 1 – Trung Tâm Kho Chi Nhánh 5-in-1 (`/portal/inventory`)** *(Đã kiểm toán, hợp nhất & chuẩn hóa)*
2. **Chương 2 – Phê Duyệt Đặc Quyền (`/portal/manager/approvals`)** *(Đã kiểm toán & chuẩn hóa)*
3. **Chương 3 – Giám Sát Két Tiền & Ca Thu Ngân (`/portal/shifts`)** *(Đã kiểm toán & chuẩn hóa)*
4. **Chương 4 – Nhân Sự & KPI Đội Ngũ (`/portal/branch/staff`)** *(Đã kiểm toán & chuẩn hóa)*
5. **Chương 5 – Chiến Lược Chi Nhánh (BI+) & Trung Tâm Báo Cáo (`/portal/branch/analytics`)** *(Đã kiểm toán & chuẩn hóa)*
6. **Chương 6 – Khiếu Nại Khách Hàng & Chăm Sóc SLA (`/portal/branch/complaints`)** *(Đã kiểm toán & chuẩn hóa)*
7. **Chương 7 – Lịch Ca & Chấm Công (`/portal/branch/roster`)** *(Đã kiểm toán & chuẩn hóa)*
8. **Chương 8 – Đơn Hàng Chi Nhánh & Điều Phối Giao Nhận (`/portal/branch/orders`, `/portal/admin/orders-dispatch`)** *(Đã kiểm toán & chuẩn hóa)*
9. **Chương 9 – Đối Soát Bù Trừ Chuỗi (`/portal/settlements`)** *(Đã kiểm toán & chuẩn hóa)*
10. **Chương 10 – Tiếp Nhận Bảo Hành & Ngoại Lệ Quản Lý (`/portal/warranty-reception`)** *(Đã kiểm toán & chuẩn hóa)*

---

## CHƯƠNG 1: TRUNG TÂM KHO CHI NHÁNH (`5-IN-1 HUB`)

Toàn bộ nghiệp vụ kho của Quản lý Chi nhánh được hợp nhất tại `/portal/inventory` (`BranchInventoryPage.jsx`) với **5 tab ngang** đồng bộ qua tham số URL `?tab=` (các đường dẫn cũ `/portal/branch/transfers` và `/portal/branch/stocktaking` tự động redirect về đúng tab tương ứng).

### 1.1. Sơ đồ luồng nghiệp vụ Kho toàn vẹn

```mermaid
flowchart TD
    S["Tab 1: Tồn kho & Quầy kệ (?tab=stock)"] -->|Bấm 'Xin từ kho này'| R["Tab 3: Đề xuất cấp hàng (?tab=requests)"]
    S -->|Điều chỉnh hàng số lượng| BI[(BranchInventory)]
    S -->|Xem Serial SOLD/RESERVED| BO["Đơn hàng Chi nhánh (?search=orderCode)"]

    R -->|Kho nguồn 'Duyệt & Xuất chuyển kho' 1 chạm| T["Tab 2: Điều chuyển kho (?tab=transfers)"]
    T -->|Xuất Multi-SKU / Hủy IN_TRANSIT| ST[(StockTransfer: IN_TRANSIT)]
    ST -->|Kho đích kiểm đếm Serial & Số lượng| REC{Đủ hàng?}
    REC -->|Đủ| OK["COMPLETED: Serial -> IN_STOCK tại đích (+BranchInventory)"]
    REC -->|Thiếu/Hỏng| DISC["COMPLETED + hasDiscrepancy: Serial thiếu -> DEFECTIVE"]
    DISC -->|Xác nhận đối soát| RES["discrepancyResolved = true"]

    K["Tab 4: Kiểm kho định kỳ (?tab=stocktakes)"] -->|Snapshot Serial + Hàng SL| STK[(Stocktake: IN_PROGRESS)]
    STK -->|Quét / Tích tay / Nhập SL| STK_DONE["COMPLETED + AuditLog (Khớp/Thiếu/Thừa)"]

    M["Tab 5: Hàng lỗi & RMA (?tab=rma)"] -->|Báo hỏng máy tại kho (-1 tồn bán)| DEF["Serial: DEFECTIVE"]
    DISC --> DEF
    DEF -->|Gom lô xuất trả HQ/Hãng| RMA["RmaOutbound: IN_PROGRESS (Serial -> WARRANTY)"]
    RMA -->|Hoàn tất RMA: RETURNED_TO_STOCK| OK_RMA["Serial -> IN_STOCK (+BranchInventory)"]
    RMA -->|Hoàn tất RMA: REPLACED_OR_CREDITED| CLS_RMA["Đóng lô RMA (Đã thu hồi/bồi hoàn)"]
```

---

### 1.2. Chi tiết 5 Tab nghiệp vụ & API tương ứng

#### A. Tab 1 — Tồn kho & Quầy kệ (`?tab=stock`)
- **Mục đích:** Giám sát tồn kho khả dụng (`quantity - reservedQuantity`), định vị quầy kệ, điều chỉnh tồn phụ kiện và tra cứu lịch sử Serial/IMEI.
- **Chức năng chính:**
  - Lọc theo **Danh mục phân cấp N cấp** (`parentId`), trạng thái (`Đủ hàng`, `Sắp hết` dựa trên `minStock` với fallback `3`, `Hết hàng`) hoặc tìm theo tên, SKU, vị trí quầy kệ.
  - **Cập nhật vị trí quầy kệ (`PATCH /api/v1/inventory/shelf-location`):** Gán vị trí vật lý (VD: `A-01-03`) trong đúng phạm vi chi nhánh đang quản lý, ghi `AuditLog`.
  - **Điều chỉnh tồn kho (`POST /api/v1/inventory/adjust`):** Chỉ áp dụng cho hàng không quản lý Serial (`isSerialManaged: false`), kiểm tra atomic OCC chống âm kho, bắt buộc lý do.
  - **Tra cứu Serial/IMEI (`SerialListDrawer`):** Hiển thị trạng thái (`IN_STOCK`, `RESERVED`, `SOLD`, `WARRANTY`, `DEFECTIVE`), tuổi tồn kho (`Tồn Xd`), nút Copy Serial, và **mã đơn hàng (`orderCode`)** có thể bấm nhảy thẳng sang `/portal/branch/orders?search=<orderCode>`.
  - **Tìm nguồn xin hàng (`GET /api/v1/inventory/sku/:productSkuId`):** Xem tồn kho thực tế tại các chi nhánh khác trên toàn chuỗi và bấm `Xin từ kho này` để mở sẵn Tab 3 (`?tab=requests`).
  - **Xuất CSV kiểm kê:** Xuất danh sách tồn kho hiện tại theo bộ lọc.

#### B. Tab 2 — Điều chuyển kho (`?tab=transfers`)
- **Mục đích:** Quản lý luân chuyển hàng hóa Multi-SKU giữa các chi nhánh (xuất đi & tiếp nhận đến).
- **Chức năng chính:**
  - **Tạo phiếu xuất (`POST /api/v1/inventory/transfers`):** Khóa cứng chi nhánh xuất theo `authUser.branchId` (với `BRANCH_MANAGER`), hỗ trợ nhiều SKU trên cùng 1 phiếu (`items[]`), chọn sản phẩm còn tồn theo **Danh mục N cấp**, chặn vượt quá `quantityAvailable`, bắt buộc chọn đủ Serial `IN_STOCK` với hàng quản lý Serial, đính kèm `carrierInfo` (đơn vị vận chuyển, tài xế, SĐT, mã vận đơn).
  - **Hủy phiếu đang đi (`PATCH /api/v1/inventory/transfers/:id/cancel`):** Cho phép chi nhánh xuất (hoặc `SUPER_ADMIN`) hủy phiếu `IN_TRANSIT` kèm lý do $\rightarrow$ tự động hoàn trả `BranchInventory` và khôi phục toàn bộ Serial về `IN_STOCK` tại kho xuất.
  - **Kiểm đếm & Tiếp nhận (`PATCH /api/v1/inventory/transfers/:id/receive`):** Hỗ trợ kiểm đếm **lưới 3 cột Serial** (quét barcode hoặc bấm tích) kết hợp **ô đếm số lượng thực nhận (`receivedItems`)** cho hàng không quản lý Serial; hỗ trợ **Lập biên bản nhận thiếu / hàng hỏng** (Serial thiếu chuyển `DEFECTIVE`, kho đích chỉ cộng đúng số lượng thực nhận).
  - **Khép kín sai lệch (`PATCH /api/v1/inventory/transfers/:id/resolve-discrepancy`):** Xác nhận đã đối soát xong biên bản sai lệch kèm `resolutionNote`, chuyển badge từ `Có sai lệch (Chờ xử lý)` $\rightarrow$ `Đã xử lý sai lệch`.
  - **Bảng xổ dòng chi tiết (Expandable Row):** Xem đầy đủ thông tin vận chuyển, người tạo/nhận/hủy, từng dòng SKU và danh sách Serial (tự thu gọn khi `> 6` mã, ưu tiên đưa mã `Thiếu/Hỏng` lên đầu).

#### C. Tab 3 — Đề xuất cấp hàng (`?tab=requests` — Pull Transfer)
- **Mục đích:** Chi nhánh chủ động đề xuất xin bổ sung hàng từ Kho Tổng HQ hoặc chi nhánh khác; kho nguồn duyệt & xuất chuyển kho trong 1 thao tác.
- **Chức năng chính:**
  - Tách 2 luồng rõ ràng: **`Chờ chi nhánh duyệt`** (ẩn form tạo để mở rộng toàn bảng) và **`Phiếu đã gửi đi`** (kèm form tạo phiếu **Multi-SKU** + lọc **Danh mục N cấp** xếp dọc).
  - **Hủy phiếu đề xuất (`PATCH /api/v1/inventory/transfer-requests/:id/cancel`):** Chi nhánh gửi yêu cầu tự hủy khi còn `PENDING`.
  - **Duyệt & Xuất chuyển kho 1 chạm (`PATCH /api/v1/inventory/transfer-requests/:id/approve`):** Kho nguồn chọn Serial `IN_STOCK` ngay tại modal duyệt và gửi `dispatchTransfer: true` $\rightarrow$ hệ thống tự kiểm tra tồn khả dụng, đổi yêu cầu sang `APPROVED`, **tự động sinh phiếu `StockTransfer` (`TRF-...`) ở trạng thái `IN_TRANSIT`** và gắn link điều hướng trực tiếp sang Tab 2.
  - **Từ chối (`PATCH /api/v1/inventory/transfer-requests/:id/reject`):** Ghi rõ lý do từ chối.

#### D. Tab 4 — Kiểm kho định kỳ (`?tab=stocktakes`)
- **Mục đích:** Đối chiếu tồn sổ sách với tồn thực tế trên quầy kệ cho **toàn bộ kho** (cả hàng Serial và hàng số lượng).
- **Chức năng chính:**
  - **Khởi tạo phiên (`POST /api/v1/inventory/stocktakes`):** Chụp snapshot đồng thời toàn bộ Serial `IN_STOCK` (`expectedSerials`) và toàn bộ mặt hàng quản lý số lượng (`quantityItems`) tại chi nhánh.
  - **Quét & Kiểm đếm (`POST /api/v1/inventory/stocktakes/:id/scan`):**
    - Hàng Serial: chia 3 nhóm (`Chưa quét / Thiếu`, `Đã quét khớp`, `Thừa / Ngoài DS`) gom theo **Tên sản phẩm & SKU**; hỗ trợ quét barcode, bấm tích tay, bỏ tích (`removeSerials`) nếu quét nhầm và nút `Khớp đủ SKU này`.
    - Hàng số lượng: nhập số lượng thực đếm từng SKU, nút `Khớp đủ tất cả`, lưu tạm và tự tính chênh lệch (`variance`).
  - **Chốt biên bản (`PATCH /api/v1/inventory/stocktakes/:id/complete`):** Khóa sổ `COMPLETED` và ghi `AuditLog` (`STOCKTAKE_COMPLETE`).

#### E. Tab 5 — Hàng lỗi & RMA (`?tab=rma`)
- **Mục đích:** Quản lý tập trung máy lỗi tại chi nhánh, gom xuất trả về HQ/Hãng và theo dõi hoàn tất xử lý.
- **Chức năng chính:**
  - **Báo hỏng máy tại kho (`POST /api/v1/inventory/rma-outbound/mark-defective`):** Chỉ `BRANCH_MANAGER` & `SUPER_ADMIN` được phép chuyển Serial từ `IN_STOCK` $\rightarrow$ `DEFECTIVE` (kèm phân loại lỗi + lý do), tự động trừ `1` khỏi `BranchInventory` và ghi `AuditLog` (`SERIAL_MARK_DEFECTIVE`). *(Thu ngân `STAFF` bị chặn `403`).*
  - **Gom xuất lô RMA (`POST /api/v1/inventory/rma-outbound`):** Tìm kiếm, `Chọn tất cả`, xuất lô Serial `DEFECTIVE` tới `HQ_CENTER` hoặc `BRAND_SERVICE` kèm mã vận đơn $\rightarrow$ Serial chuyển sang `WARRANTY`.
  - **Lịch sử & Hoàn tất RMA (`PATCH /api/v1/inventory/rma-outbound/:id/complete`):** Xổ dòng xem chi tiết từng máy trong lô RMA; xác nhận hoàn tất theo 2 hướng: `RETURNED_TO_STOCK` (đã sửa xong $\rightarrow$ khôi phục Serial `IN_STOCK` và cộng lại `BranchInventory`) hoặc `REPLACED_OR_CREDITED` (thu hồi/bồi hoàn $\rightarrow$ đóng lô).

---

### 1.3. Bảng kiểm soát phân quyền, ràng buộc & mã lỗi

| Nghiệp vụ | Điều kiện / Ràng buộc | Mã lỗi / Kết quả |
| :--- | :--- | :--- |
| **Cập nhật quầy kệ / Điều chỉnh tồn** | `BRANCH_MANAGER` thao tác trên chi nhánh khác; điều chỉnh tồn hàng Serial | `403 CROSS_BRANCH_ACCESS_DENIED` / `400` |
| **Tạo phiếu điều chuyển** | Vượt `quantityAvailable` hoặc thiếu/sai trạng thái Serial `IN_STOCK` | `400 INSUFFICIENT_STOCK` / `400 INVALID_SERIAL` |
| **Hủy phiếu điều chuyển** | Chi nhánh đích/khác hủy hộ; hủy phiếu đã `COMPLETED`/`CANCELLED` | `403 CROSS_BRANCH_ACCESS_DENIED` / `400` |
| **Tiếp nhận điều chuyển** | Thực nhận ít hơn xuất mà không lập biên bản; `receivedQuantity` âm hoặc vượt xuất | `400 INVALID_RECEIVED_QUANTITY` |
| **Xử lý sai lệch chuyển kho** | Phiếu chưa có sai lệch hoặc đã `discrepancyResolved = true` | `400 NO_DISCREPANCY_TO_RESOLVE` / `400 DISCREPANCY_ALREADY_RESOLVED` |
| **Đề xuất cấp hàng** | Kho nguồn = kho nhận; chi nhánh xin tự duyệt phiếu của mình | `400 SAME_BRANCH_ERROR` / `403 CROSS_BRANCH_ACCESS_DENIED` |
| **Báo hỏng máy tại kho** | `STAFF` gọi API; Serial không phải `IN_STOCK` tại chi nhánh | `403 FORBIDDEN` / `400 INVALID_SERIAL_STATUS` |
| **Hoàn tất RMA** | Phiếu đã `COMPLETED`; chi nhánh khác thao tác | `400 RMA_ALREADY_COMPLETED` / `403 CROSS_BRANCH_ACCESS_DENIED` |

---

### 1.4. Kiểm chứng dữ liệu Seed & Test Tự động
- **Integration Tests (Backend):**
  - `tests/integration/inventory.test.js`: **19 / 19 passed**
  - `tests/integration/stocktake-rma.test.js`: **6 / 6 passed**
  - `tests/integration/seed-script.test.js`: **1 / 1 passed**
- **Frontend Production Build:** `npm --prefix code/client run build` thành công (**2682 modules**, `889ms`).
- **Dữ liệu Seed mẫu tại `BR-Q1` (`seedExpansion.js`):** Có đủ phiếu chuyển Multi-SKU (`TRF-HQ-Q1-MULTI-01`), lô lớn 10 Serial (`TRF-HQ-Q1-BULK-01`), phiếu sai lệch chờ/đã xử lý (`TRF-TD-Q1-DONE-01`, `TRF-TD-Q1-RES-01`), phiếu đã hủy (`TRF-Q1-TD-CANCEL-01`), phiên kiểm kho thật cả Serial + Số lượng (`STK-Q1-INPROG-01`), đề xuất cấp hàng (`REQ-TDUC-Q1-002`, `REQ-Q1-HQ-003`) và phiếu RMA (`RMA-Q1-261110-01`).

---

## CHƯƠNG 2: PHÊ DUYỆT ĐẶC QUYỀN (`/portal/manager/approvals`)

Phân hệ **Phê duyệt đặc quyền** (`ManagerApprovalsPage.jsx`) là lớp kiểm soát nội bộ (maker-checker) ngăn chặn rủi ro thất thoát tiền mặt, hoàn tiền giá trị lớn, hủy hóa đơn POS trái phép và chi phí vận hành vượt ngưỡng tại chi nhánh. Toàn bộ phiếu được hệ thống **tự động sinh** khi thao tác vượt ngưỡng tại POS / Đổi trả / Chi phí OPEX (không tạo thủ công trên trang duyệt).

### 2.1. Ma trận 2 cấp duyệt & Ngưỡng kiểm soát (`APPROVAL_THRESHOLDS`)

| Loại yêu cầu (`type`) | Nguồn phát sinh | Ngưỡng kích hoạt | Cấp duyệt (`approvalLevel`) | Tác động khi `Duyệt & Thực thi` |
| :--- | :--- | :--- | :--- | :--- |
| `HIGH_VALUE_RETURN` | Thu ngân đổi/trả đơn POS | Giá trị hoàn `> 5.000.000đ` | `BRANCH_MANAGER` | Tự động tạo phiếu trả (`returnCode`), hoàn `BranchInventory` & `Serial -> IN_STOCK`, trừ két ca nếu hoàn tiền mặt |
| `LARGE_CASH_OUT` | Thu ngân chi tiền két ca | Số tiền chi `> 1.000.000đ` | `BRANCH_MANAGER` | Tự động ghi nhận `cashDrops` vào `PosShift` đang mở và trừ `expectedEndingBalance` |
| `VOID_POS_ORDER` | Thu ngân xin hủy hóa đơn POS | Mọi hóa đơn POS cần hủy | `BRANCH_MANAGER` | Tự động hủy đơn `Order -> CANCELLED`, hoàn kho/Serial, trừ két ca nếu thanh toán tiền mặt |
| `EXECUTIVE_HIGH_REFUND` | Đổi/trả giá trị rất lớn | Giá trị hoàn `> 20.000.000đ` | `EXECUTIVE` (`SUPER_ADMIN`) | Thực thi hoàn trả tương tự sau khi HQ phê duyệt |
| `EXECUTIVE_EXPENSE` | Quản lý CN tạo chi phí OPEX | Chi phí `>= 5.000.000đ` | `EXECUTIVE` (`SUPER_ADMIN`) | Chuyển trạng thái `BranchExpense` sang đã duyệt cấp HQ |

### 2.2. Sơ đồ luồng phê duyệt & thực thi

```mermaid
flowchart TD
    ACT["Thao tác vượt ngưỡng (POS / Đổi trả / Chi OPEX)"] -->|Hệ thống tự sinh ApprovalRequest| PEND["PENDING (Chờ duyệt)"]
    PEND -->|Chuông cảnh báo 2 chiều| BELL["ApprovalAlertBell (BRANCH_MANAGER / SUPER_ADMIN)"]
    PEND -->|Người gửi bấm 'Hủy yêu cầu'| CANC["CANCELLED (PATCH /:id/cancel) + AuditLog"]
    PEND -->|Cấp có thẩm quyền bấm 'Từ chối'| REJ["REJECTED (PATCH /:id/reject) + reviewNote"]
    PEND -->|Cấp có thẩm quyền xác nhận Modal| APP["APPROVED (PATCH /:id/approve)"]
    APP -->|Thực thi tự động trong Transaction| EXEC["Cập nhật Order / BranchInventory / Serial / PosShift + lưu executionResult"]
```

### 2.3. Các điểm chuẩn hóa & API tương ứng

- **Phân tách cấp duyệt (`approvalLevel`):**
  - `GET /api/v1/approvals` mặc định khóa `BRANCH_MANAGER` chỉ xem phiếu cấp `BRANCH_MANAGER` thuộc chi nhánh mình quản lý.
  - Chế độ chuyển tab **Phiếu đã gửi HQ (`?approvalLevel=EXECUTIVE`)** cho phép Quản lý chi nhánh theo dõi các phiếu OPEX/hoàn tiền lớn đã gửi lên HQ, **ẩn hoàn toàn nút Duyệt / Từ chối** để tránh lỗi `403`, và cho phép tự hủy khi phiếu còn `PENDING`.
- **Chi tiết `payload` & `executionResult`:** Mỗi thẻ yêu cầu hiển thị đầy đủ dữ liệu đầu vào (`refundMethod`, danh sách sản phẩm trả/đổi, hạng mục chi két) và kết quả sau khi hệ thống tự động thực thi (`returnCode`, `newOrderCode`, `shiftCode`, `expectedEndingBalance`, `orderCode`, `expenseCode`).
- **Xác nhận trước khi thực thi (`approveTarget` Modal):** Bắt buộc xác nhận qua modal kèm ô ghi chú duyệt tùy chọn trước khi gọi `PATCH /api/v1/approvals/:id/approve`.
- **Tìm kiếm, lọc & phân trang:** Hỗ trợ `?search=` (tìm theo `requestCode`, `targetCode`, `reason`, `requestedBy.fullName`), lọc theo `status`, `type`, phân trang qua `DataTablePagination`.
- **Tự hủy yêu cầu (`PATCH /api/v1/approvals/:id/cancel`):** Chỉ người gửi ban đầu (`requestedBy.userId`) hoặc `SUPER_ADMIN` mới được hủy khi phiếu đang `PENDING`, chuyển sang `CANCELLED` và ghi `AuditLog` (`APPROVAL_REQUEST_CANCEL`).
- **Dữ liệu Seed mẫu tại `BR-Q1` (`seedExpansion.js`):** Có đủ phiếu chờ duyệt thực thi thật (`APR-BM-Q1-001`, `APR-Q1-RET-PEND-01`, `APR-Q1-VOID-PEND-01`), đã duyệt kèm `executionResult` (`APR-STF-Q1-OK01`, `APR-Q1-RET-DONE-01`), từ chối (`APR-STF-Q1-REJ02`), tự hủy (`APR-Q1-VOID-CANC-01`) và phiếu gửi HQ (`APR-Q1-EXEC-OPEX-01`, `APR-Q1-EXEC-RET-01`).

---

## CHƯƠNG 3: GIÁM SÁT KÉT TIỀN & CA THU NGÂN (`/portal/shifts`)

Phân hệ **Báo cáo Két tiền & Ca thu ngân POS** (`PosShiftReportPage.jsx`) giúp Quản lý Chi nhánh (`BRANCH_MANAGER`) giám sát dòng tiền mặt trực tiếp tại các quầy thu ngân, đối soát tiền mặt với doanh thu phi tiền mặt (VietQR/VNPAY), xử lý chênh lệch cuối ca (UC-BM-03) và chốt ca hộ khi nhân viên quên chốt ca.

### 3.1. Sơ đồ luồng giám sát & xử lý lệch ca

```mermaid
flowchart TD
    OPEN["Thu ngân Mở ca (OPEN)"] -->|Bán hàng / Thu-Chi nội bộ / Nộp két| LIVE["Live Cash Monitor (GET /shifts/monitor)"]
    LIVE -->|Ca mở > 12h chưa chốt| FORCE["Quản lý bấm 'Chốt hộ' (POST /shifts/:id/close)"]
    OPEN -->|Thu ngân tự kiểm đếm mệnh giá & chốt| CLOSED["Ca Đã Chốt (CLOSED)"]
    FORCE --> CLOSED
    CLOSED -->|discrepancy = 0| BAL["Cân khớp (0 đ) -> Hoàn tất"]
    CLOSED -->|discrepancy != 0| UNRES["Chênh lệch (UNRESOLVED)"]
    UNRES -->|Kiểm tra Dual-Control: Quản lý != Thu ngân đứng ca| RES["Lập Biên bản (PATCH /shifts/:id/resolve-discrepancy)"]
    RES --> TYPES["CONFIRMED / DEDUCT_STAFF / BRANCH_EXPENSE / FOUND_LATER -> RESOLVED + AuditLog"]
```

### 3.2. Các điểm chuẩn hóa & API tương ứng

- **Giám sát trực tiếp (`GET /api/v1/shifts/monitor`):**
  - Hiển thị tổng tiền mặt lý thuyết đang có trong các ca `OPEN` (`totalLiveCashInDrawers`) và số ca `CLOSED` có chênh lệch chưa lập biên bản (`unresolvedDiscrepancyCount`).
  - Nút **Xử lý ca** mở trực tiếp Modal lập biên bản đối soát ngay cả khi ca lệch đang bị ẩn bởi bộ lọc hoặc ở trang khác, kèm nút **Lọc tất cả** ca chưa xử lý.
- **Lịch sử ca & Thống kê tổng (`GET /api/v1/shifts/history`):**
  - Tự động scope theo `branchId` của Quản lý chi nhánh.
  - Hỗ trợ tìm theo mã ca (`search`), lọc theo **Thu ngân (`cashierId`)**, **Trạng thái (`OPEN` / `CLOSED`)**, **Đối soát két (`discrepancyStatus`: `HAS_DISCREPANCY` / `UNRESOLVED` / `RESOLVED`)** và khoảng thời gian chi tiết **`datetime-local`** (kèm nút chọn nhanh `Hôm nay`, `7 ngày`, `Đặt lại`).
  - Trả về `summary` tổng hợp toàn bộ kết quả lọc (`totalCashCollected`, `discrepancyCount`, `unresolvedCount`) thay vì chỉ cộng trên trang hiện tại.
- **Chi tiết đối soát từng ca (`GET /api/v1/shifts/:id/detail`):**
  - Tách bạch rõ 2 cột **Đối soát két tiền mặt** (gồm bảng kê mệnh giá thực đếm `denominations` và giải trình lúc chốt ca `discrepancyNote`) và **Doanh thu phi tiền mặt** (VietQR / VNPAY).
  - Khối **Biên Bản Đối Soát & Xử Lý Chênh Lệch Quỹ Cuối Ca** được tách thành card độc lập bên dưới: gửi đúng trường `note` tới `PATCH /api/v1/shifts/:id/resolve-discrepancy`, kiểm tra `discrepancyResolution.status === 'RESOLVED'` để hiển thị biên bản đã hoàn tất, và áp dụng kiểm soát kép (**Dual-Control**: chặn quản lý tự duyệt lệch cho ca do chính mình đứng bán).
  - Liệt kê phiếu thu/chi nội bộ, nộp két an toàn, danh sách đơn hàng phát sinh trong ca (kèm link nhảy sang `/portal/branch/orders?search=<orderCode>`) và hỗ trợ **In biên bản bàn giao ca** (`ShiftHandoverPrintModal`).
- **Quản lý chốt ca hộ (`POST /api/v1/shifts/:id/close`):** Gắn nhãn cảnh báo `Mở Xh` cho ca treo `>= 12` giờ và cho phép Quản lý nhập số tiền thực đếm + giải trình để chốt ca hộ thu ngân.
- **Dữ liệu Seed mẫu tại `BR-Q1` (`seedExpansion.js`):** Có đủ ca đang mở (`SHF-TODAY-Q1-OPEN`), ca mở treo 15h (`SHF-Q1-OPEN-OVERDUE`), ca lệch thiếu chưa xử lý kèm bảng mệnh giá (`SHF-Q1-DISC-UNRES`), ca lệch dư đã lập biên bản (`SHF-Q1-DISC-RES01`), ca quản lý tự bán để test Dual-Control (`SHF-Q1-MGR-DUAL`) và ca cân khớp (`SHF-20261109-Q1`).

---

## CHƯƠNG 4: NHÂN SỰ & KPI ĐỘI NGŨ (`/portal/branch/staff`)

Phân hệ **Nhân sự Chi nhánh & Bảng xếp hạng KPI** (`BranchStaffPage.jsx`) giúp Quản lý Chi nhánh (`BRANCH_MANAGER`) theo dõi hiệu suất bán hàng & hậu mãi của đội ngũ (UC-BM-02), giao KPI/hoa hồng dựa trên dữ liệu lịch sử 6 tháng, tra cứu chi tiết hoạt động từng nhân sự, xuất báo cáo CSV và quản trị vòng đời tài khoản `STAFF` thuộc chi nhánh mình (UC-BM-01).

### 4.1. Sơ đồ luồng quản trị Nhân sự & KPI

```mermaid
flowchart TD
    MGR["Quản lý Chi nhánh (/portal/branch/staff)"] -->|Tab 1: Xếp hạng KPI| KPI["GET /analytics/branch-staff-kpi (today / 7d / 30d / month / quarter / custom)"]
    KPI -->|Bấm vào dòng nhân sự| DRW["StaffDetailDrawer: GET /analytics/branch-staff-kpi/:staffId/detail"]
    DRW -->|Tra cứu chéo ?search=| LINK["Đơn hàng (/portal/branch/orders) / Ca trực (/portal/shifts) / Bảo hành (/portal/warranty-reception)"]
    KPI -->|Bấm 'Cài KPI' (chỉ STAFF)| MOD["Modal Cài KPI + Lịch sử 6 tháng & Gợi ý +10% / +15%"]
    MOD -->|PATCH /users/:id| USR[(User: monthlyKpiTarget, commissionRate)]
    KPI -->|Bấm 'Xuất CSV'| CSV["Tải file kpi-nhan-su-*.csv (UTF-8 BOM)"]
    MGR -->|Tab 2: Tài khoản nhân sự| ACC["GET /users (khóa cứng branchId cho BRANCH_MANAGER)"]
    ACC -->|Tạo / Sửa / Đặt lại MK| CRUD["POST / PATCH /users (assertManagerStaffScope)"]
    ACC -->|Khóa / Mở khóa (Modal xác nhận)| LOCK["PATCH /users/:id/status -> Thu hồi Session ngay khi khóa"]
```

### 4.2. Các điểm chuẩn hóa & API tương ứng

- **Bảng xếp hạng KPI & Thống kê tổng (`GET /api/v1/analytics/branch-staff-kpi`):**
  - 4 thẻ thống kê cân đối: *Tổng doanh số đội ngũ*, *Tổng đơn hoàn tất*, *Top 1 doanh số*, và *Hài lòng 5★ & Tổng hoa hồng dự kiến*.
  - 2 biểu đồ đặt cạnh nhau: **Doanh số thuần vs Mục tiêu KPI** (`BarChart`) và **Tỷ trọng đóng góp doanh số** (`PieChart`).
  - Hỗ trợ 5 mốc chọn nhanh (`Hôm nay`, `7 ngày qua`, `30 ngày qua`, `Tháng này`, `Quý này`) và `Tùy chỉnh` (`datetime-local`), giữ cơ chế tải lại theo thao tác/nút **Làm mới** để giảm tải DB.
  - Cột *Đơn hoàn tất* tách rõ `(X POS • Y Online)`; cột *KPI / Hoa hồng* hiển thị thanh tiến độ `% đạt KPI` và hoa hồng dự kiến (`netRevenue * commissionRate / 100`), ẩn nút `Cài KPI` với dòng `BRANCH_MANAGER` (`Chỉ HQ cài`).
  - Hỗ trợ **Xuất CSV** toàn bộ bảng xếp hạng theo kỳ lọc hiện tại (UTF-8 BOM cho Excel).
- **Hồ sơ chi tiết nhân sự (`GET /api/v1/analytics/branch-staff-kpi/:staffId/detail`):**
  - Bấm trực tiếp vào bất kỳ dòng nhân sự nào để mở `StaffDetailDrawer` gồm 5 tab: *Xu hướng 6 tháng* (`AreaChart` + tăng trưởng từng tháng), *Đơn hàng*, *Ca trực & Lệch két*, *Bảo hành*, và *Đánh giá & Yêu cầu phê duyệt đặc quyền*.
  - Cho phép nhảy thẳng và tự động điền `?search=` sang `/portal/branch/orders`, `/portal/shifts`, và `/portal/warranty-reception`.
- **Giao KPI & Hoa hồng có cơ sở dữ liệu:** Modal `Cài KPI` tự động tải doanh thu tháng trước & trung bình 3 tháng, cung cấp nút gợi ý 1 chạm (`= TB 3 tháng`, `+10% tháng trước`, `+15% TB 3 tháng`) và tính trước quỹ hoa hồng dự kiến khi đạt 100% KPI.
- **Quản trị tài khoản & Đổi mật khẩu (`GET/POST/PATCH /api/v1/users` & `PortalLayout`):**
  - `UserService.getUsers` khóa cứng `branchId` và giới hạn role `STAFF`/`BRANCH_MANAGER` khi `BRANCH_MANAGER` truy vấn.
  - Khóa/Mở khóa tài khoản có Modal xác nhận; khi khóa sẽ thu hồi toàn bộ `Session` ngay lập tức.
  - Nhân sự không thể xem mật khẩu cũ của người khác (hash một chiều `bcrypt`); Quản lý có thể đặt lại mật khẩu mới cho `STAFF` qua `UserFormModal`, và mọi nhân sự Portal có thể tự **Đổi mật khẩu nhanh** qua biểu tượng chìa khóa ở góc dưới thanh sidebar (`PortalLayout.jsx`).
- **Dữ liệu Seed mẫu tại `BR-Q1` (`seedExpansion.js`):** Đã gắn `monthlyKpiTarget` & `commissionRate` cho `staffQ1User` (`120tr / 0.8%`) và `staff2Q1User` (`80tr / 0.5%`), bổ sung đơn lịch sử 1–3 tháng trước (`ORD-POS-Q1-HIST-M1..M3`, `ORD-POS-Q1-S2-HIST`) và 1 tài khoản đang khóa (`staff3.q1@techstore.com`, `isActive: false`) để test đầy đủ mọi trạng thái.

---

## CHƯƠNG 5: CHIẾN LƯỢC CHI NHÁNH (BI+) & TRUNG TÂM BÁO CÁO (`/portal/branch/analytics`)

Phân hệ **Phân tích Đa kênh & Báo cáo Chi nhánh** (`BranchAnalyticsPage.jsx` + `BranchReportHubTab.jsx`) kết hợp giữa **Business Intelligence (BI+)** phục vụ ra quyết định điều hành và **Trung tâm Xuất 5 Bộ Hồ Sơ Báo Cáo** tổng hợp trực tiếp từ dữ liệu gốc (không tạo bảng snapshot trùng lặp).

### 5.1. Sơ đồ luồng Phân tích BI+ & Xuất Báo Cáo

```mermaid
flowchart TD
    MGR["Quản lý Chi nhánh (/portal/branch/analytics)"] -->|Tab 1: Phân tích BI+| BI["GET /analytics/branch-strategy (1d / 7d / 30d / 90d)"]
    BI -->|Doanh thu, Lãi gộp, Tăng trưởng & Danh mục| CHART["Xu hướng ngày + Giờ vàng 24h + Danh mục"]
    BI -->|Cảnh báo thiếu hàng| REQ["Chuyển sang /portal/inventory?tab=requests"]
    BI -->|Cảnh báo tồn > 30 ngày| TRF["Chuyển sang /portal/inventory?tab=transfers / ?tab=stock&search=sku"]
    MGR -->|Tab 2: Trung tâm Báo cáo| REP["GET /analytics/branch-reports (5 loại báo cáo)"]
    REP --> TYPES["Cuối ngày | Bán hàng & LN | Tồn kho | Nhân viên KPI | Tài chính & Két"]
    TYPES -->|Xem trước & Tải hồ sơ| EXP["Xuất CSV (UTF-8 BOM) / In PDF A4"]
```

### 5.2. Chi tiết 2 Tab nghiệp vụ & API tương ứng

- **Tab 1 — Phân tích Kinh doanh BI+ (`GET /api/v1/analytics/branch-strategy`):**
  - **5 thẻ KPI tổng quan:** Doanh thu đa kênh kèm `%` tăng trưởng so với kỳ liền trước (`revenueGrowthPercent`), **Lợi nhuận gộp & Biên lợi nhuận (%)** (`grossProfit`, `grossMarginPercent`), Tỷ trọng POS vs Online, Khung giờ cao điểm 24h, và Cảnh báo tồn kho `> 30 ngày`.
  - **3 khối biểu đồ phân tích:** Xu hướng Doanh thu POS vs Online theo ngày (`dailyTrend`), Khung giờ cao điểm **24h (`00h–23h`)** bao gồm cả đơn Online ban đêm, và **Cơ cấu Doanh thu & Lãi gộp theo Danh mục sản phẩm** (`categoryBreakdown`).
  - **Bảng Tốc độ bán hàng (`salesVelocity`) & Hàng tồn lâu (`agingStock`):**
    - Tính số lượng bán thuần đã trừ `returnedQuantity`, đối chiếu với **tồn khả dụng (`quantity - reservedQuantity`)**, hỗ trợ chuyển sắp xếp **`Theo SL`** / **`Theo Lãi gộp`**.
    - Gắn nút chuyển tiếp sang `/portal/inventory?tab=requests`, `?tab=transfers`, và `?tab=stock&search=<sku>` (tự động điền sẵn bộ lọc tìm kiếm).
- **Tab 2 — Trung tâm Xuất Báo Cáo (`GET /api/v1/analytics/branch-reports`):**
  - Tổng hợp trực tiếp (on-the-fly) từ `Order`, `BranchInventory`, `Serial`, `PosShift`, `WarrantyTicket`, `BranchExpense`, `InterBranchSettlement` — đảm bảo số liệu luôn khớp 100% dữ liệu gốc.
  - Bao phủ **5 bộ hồ sơ cốt lõi:** `END_OF_DAY` (Cuối ngày), `SALES_PROFIT` (Bán hàng & Lợi nhuận), `INVENTORY` (Hàng hóa & Định giá tồn kho), `STAFF_KPI` (Nhân viên & KPI), `FINANCE_CASH` (Tài chính, Két tiền & OPEX).
  - Hỗ trợ lọc kỳ (`Hôm nay`, `7 ngày`, `30 ngày`, `Tháng này`, `Tùy chỉnh`), xem trước bảng phân trang, **Xuất CSV** (UTF-8 BOM cho Excel) và **In / Xuất PDF** (khổ A4 kèm chữ ký xác nhận).

---

## CHƯƠNG 6: KHIẾU NẠI KHÁCH HÀNG & CHĂM SÓC SLA (`/portal/branch/complaints`)

Phân hệ **Tiếp nhận Khiếu nại & Theo dõi Bảo hành Chuỗi** (`BranchComplaintsPage.jsx`) là đầu mối xử lý các sự cố vượt cấp từ quầy (`Escalation`) và yêu cầu hậu mãi trực tuyến do khách hàng gửi (`UC-BM-08`), kết hợp giám sát tiến độ bảo hành để tránh trễ hẹn.

### 6.1. Sơ đồ luồng Khiếu nại SLA & Watchlist Bảo hành

```mermaid
flowchart TD
    SRC1["Nhân viên lập phiếu Escalation (POST /complaints)"] --> OPEN["OPEN (Chờ xử lý)"]
    SRC2["Khách hàng gửi từ Storefront (POST /complaints/customer)"] --> OPEN
    OPEN -->|Quản lý theo dõi SLA 4h / 24h / 48h| INV["INVESTIGATING (Đang xác minh)"]
    INV -->|Ghi phương án & bồi hoàn| DONE["RESOLVED / CLOSED (PATCH /complaints/:id) + AuditLog"]
    DONE -->|Đồng bộ kết quả| CUS["Khách hàng xem kết quả tại Storefront"]

    WT["Tab 2: Bảo Hành Cần Chú Ý (GET /complaints/warranty-watchlist)"] -->|Lọc trừ RETURNED & CANCELLED| ATT{"QUOTATION_PENDING / READY_FOR_PICKUP / > 3 ngày?"}
    ATT -->|Có| CALL["Cảnh báo 'Cần gọi cập nhật khách' -> Link Mở phiếu BH"]
```

### 6.2. Các điểm chuẩn hóa & API tương ứng

- **Thống kê & Cảnh báo SLA (`BranchComplaintsPage.jsx`):**
  - 3 thẻ tóm tắt: *Ca đang mở / xác minh*, *Ca trễ hạn SLA*, và *Bảo hành cần gọi khách*.
  - Tự động tính thời gian mở phiếu và cảnh báo **`Trễ SLA`** theo 3 mức độ: **`CRITICAL` (4h)**, **`HIGH` (24h)**, **`NORMAL` (48h)**.
- **Tìm kiếm, Lọc & Tạo phiếu đầy đủ (`GET /api/v1/complaints`, `POST /api/v1/complaints`):**
  - Hỗ trợ tìm kiếm theo mã phiếu, mã đơn, Serial, tên/SĐT khách; lọc theo Trạng thái (`OPEN`, `INVESTIGATING`, `RESOLVED`, `CLOSED`), Mức độ, và Loại yêu cầu (`SERVICE_COMPLAINT`, `WARRANTY_REQUEST`, `RETURN_REQUEST`).
  - Modal tạo phiếu bổ sung đầy đủ `requestType` và `serialNumber`; thẻ khiếu nại có link **`Đơn: <orderCode>`** nhảy thẳng sang `/portal/branch/orders?search=<orderCode>`, hiển thị Quản lý phụ trách và thời gian hoàn tất.
- **Bảo hành cần chú ý (`GET /api/v1/complaints/warranty-watchlist`):**
  - Loại trừ cả phiếu đã trả (`RETURNED`) và đã hủy (`CANCELLED`); gắn nút **`Mở phiếu BH`** chuyển thẳng sang `/portal/warranty-reception?search=<ticketCode>`.
- **Dữ liệu Seed mẫu tại `BR-Q1` (`seedExpansion.js`):** Có đủ ca trễ SLA (`CMP-Q1-CRIT-SLA`), ca đang xác minh (`CMP-Q1-INV-003`), ca chờ xử lý (`CMP-Q1-OPEN-001`, `CMP-Q1-WAR-ONLINE-01`, `CMP-CUS-RET-002`) và ca đã giải quyết (`CMP-Q1-DONE-002`).

---

## CHƯƠNG 7: LỊCH CA & CHẤM CÔNG (`/portal/branch/roster`)

Phân hệ **Lịch Phân Ca Tuần & Chấm Công** (`BranchRosterPage.jsx`) sử dụng giao diện lưới thời gian theo tuần (Google Calendar View, `07:00–23:00`) giúp Quản lý Chi nhánh phân công ca cố định hoặc **Ca Linh Động (`CUSTOM`)**, kiểm soát chấm công GPS, duyệt yêu cầu đổi ca và tổng hợp giờ công tuần (`UC-BM-09`).

### 7.1. Sơ đồ luồng Phân ca, Chấm công hộ & Đổi ca

```mermaid
flowchart TD
    MGR["Quản lý Chi nhánh xếp ca (POST /roster)"] --> CHK{"Nhân viên isActive?"}
    CHK -->|Không| ERR1["400 STAFF_INACTIVE"]
    CHK -->|Có| SCH["SCHEDULED (MORNING / AFTERNOON / SPLIT / CUSTOM)"]

    SCH -->|Chính chủ Check-in + GPS| CI["CHECKED_IN hoặc LATE (> startMinutes + 10)"]
    SCH -->|Quản lý Check-in hộ + Lý do >= 3 ký tự| CI2["CHECKED_IN/LATE + AuditLog ROSTER_PROXY_CHECKIN"]
    SCH -->|Ca hôm nay/quá khứ không đi làm| ABS["PATCH /roster/:id/absent -> ABSENT + AuditLog ROSTER_MARK_ABSENT"]

    CI --> CO["Check-out / Check-out hộ (+ Lý do) -> COMPLETED"]
    SCH -->|Nhân viên xin đổi ca| SW["PENDING (SWAP_WITH_SHIFT / HANDOVER_TO_STAFF / CHANGE_SLOT)"]
    SW -->|Quản lý Duyệt / Từ chối + reviewNote| SWD["Cập nhật lịch tự động + AuditLog ROSTER_SWAP_REVIEW"]
```

### 7.2. Các điểm chuẩn hóa & API tương ứng

- **Hỗ trợ Ca Linh Động (`CUSTOM`) theo giờ tùy chỉnh:**
  - `WorkSchedule` (`workSchedule.model.js`) và `roster.dto.js` bổ sung `SHIFT_TYPES.CUSTOM` kèm `customStartTime` / `customEndTime` (`HH:mm`, kiểm tra trong khoảng `06:00–23:59` và giờ kết thúc sau giờ bắt đầu), áp dụng cho cả Xếp ca mới lẫn Đổi ngày/giờ (`CHANGE_SLOT`).
  - `RosterService.resolveShiftWindow` tính mốc đi muộn (`> startMinutes + 10`) linh hoạt theo đúng giờ bắt đầu của ca `CUSTOM`.
- **Thuật toán chống đè cột Calendar & Giao diện tối:**
  - Thay chia cột cứng bằng `layoutDayShifts` nhóm các ca có khoảng giờ `[startHour, endHour)` thực sự giao nhau; ca không giao nhau hiển thị full-width.
  - Chuẩn hóa `[color-scheme:dark]` trên toàn bộ `<select>`, `<input type="date">`, `<input type="time">`.
- **Phân quyền Chấm công hộ bắt buộc lý do & Đánh dấu Vắng mặt (`ABSENT`):**
  - Trên thẻ ca ở lưới lịch chỉ hiện nút **Check-in / Check-out** nhanh cho chính chủ (`isMine`).
  - Thao tác **Check-in hộ / Check-out hộ (Quản lý)** nằm trong modal chi tiết ca, mở modal chọn nhanh/nhập lý do bắt buộc (tối thiểu 3 ký tự, thiếu trả `400 PROXY_REASON_REQUIRED`), lưu `proxyCheckInReason` / `proxyCheckOutReason` và ghi `AuditLog` (`ROSTER_PROXY_CHECKIN`, `ROSTER_PROXY_CHECKOUT`).
  - Bổ sung API `PATCH /api/v1/roster/:id/absent` (`BRANCH_MANAGER` / `SUPER_ADMIN`) cho ca `SCHEDULED` từ hôm nay trở về trước, ghi `AuditLog` (`ROSTER_MARK_ABSENT`).
- **Tổng hợp chấm công tuần & Xuất CSV:**
  - Bảng tổng hợp theo từng nhân sự (Tổng ca, Hoàn tất, Đang trực, Đi muộn, Vắng mặt, Giờ kế hoạch, Giờ thực tế) kèm nút **Xuất CSV Chấm Công** (UTF-8 BOM).
  - Xóa ca (`DELETE /api/v1/roster/:id`) yêu cầu hộp thoại xác nhận và ghi `AuditLog` (`ROSTER_REMOVE`); từ chối đổi ca mở modal nhập `reviewNote`.

---

## CHƯƠNG 8: ĐƠN HÀNG CHI NHÁNH & ĐIỀU PHỐI GIAO NHẬN (`/portal/branch/orders`, `/portal/admin/orders-dispatch`)

Phân hệ giúp Quản lý Chi nhánh giám sát toàn bộ hóa đơn POS tại quầy, đơn Click & Collect và đơn B2C giao tận nhà phân bổ về chi nhánh (`BranchOrdersPage.jsx`), đồng thời phối hợp đóng gói/gán Serial trên màn hình Điều phối B2C (`OrderDispatchPage.jsx`).

### 8.1. Phân tách quyền Quản lý Chi nhánh vs Thu ngân & Luồng Điều phối

```mermaid
flowchart TD
    B2C["Đơn B2C Online (PENDING)"] -->|Chỉ SUPER_ADMIN: PATCH /orders/:id/allocate + AuditLog| PROC["PROCESSING tại Chi nhánh được giao"]
    PROC -->|STAFF / BRANCH_MANAGER: Quét Serial & Đóng gói| READY["READY_FOR_SHIPPING / READY_FOR_PICKUP"]
    READY -->|Bàn giao / Giao xong| DONE["COMPLETED (Kích hoạt E-Warranty)"]

    PROC -->|Chỉ BRANCH_MANAGER / SUPER_ADMIN: PATCH /orders/:id/cancel| CAN["CANCELLED (Modal lý do + Hoàn kho/Serial)"]
    DONE -->|POS COMPLETED muốn hủy| VOID["Gửi Phê duyệt đặc quyền (Chương 2)"]
    DONE -->|Trả 1 phần / toàn bộ| RET["PARTIALLY_RETURNED / RETURNED -> Tự đồng bộ Bù trừ (Chương 9)"]
```

### 8.2. Các điểm chuẩn hóa & API tương ứng

- **Khóa chặt quyền Điều phối liên chi nhánh (`allocateOrder`):**
  - Route `PATCH /api/v1/orders/:id/allocate` giới hạn chỉ `USER_ROLES.SUPER_ADMIN` (`403 ACCESS_DENIED` nếu `BRANCH_MANAGER` gọi chuyển đơn sang chi nhánh khác), chỉ cho phép khi đơn ở `PENDING` hoặc `PROCESSING`, và ghi `AuditLog` (`ORDER_ALLOCATE`).
- **Quản trị & Đối soát đơn tại `BranchOrdersPage.jsx`:**
  - Giữ nguyên quyền xem danh sách đơn của Thu ngân để hỗ trợ bàn giao đa ca; riêng `BRANCH_MANAGER` có quyền **Hủy đơn & Hoàn kho** (`cancelOrder`) qua **Modal dark-theme** kèm gợi ý lý do thay cho `window.prompt`.
  - Bổ sung nút **Xuất CSV** (hiển thị với `isManager`) kết xuất danh sách đơn đang lọc kèm danh sách Serial xuất kho.
  - Bộ lọc **Mọi người phụ trách (`staffFilter`)** lọc theo `order.staffId` (bao gồm `UNASSIGNED` — *Hệ thống Online chưa gán*).
- **Loại bỏ số liệu hard-code trên Điều phối B2C (`OrderDispatchPage.jsx`, `B2COrderDispatchTable.jsx`):**
  - Tính động `needSerialCount`, `clickCollectReadyCount`, và `slaRemaining` theo `createdAt` thực tế (mốc SLA 2 giờ; quá hạn báo `Quá hạn SLA`).
  - Lọc bỏ đơn `CANCELLED` / `RETURNED` và bổ sung nút **Giao xong** trực tiếp trên bảng điều phối cho các đơn `READY_FOR_SHIPPING` / `READY_FOR_PICKUP` / `SHIPPING`.
- **Dữ liệu Seed mẫu tại `BR-Q1` (`seedExpansion.js`):** Đầy đủ các trạng thái `PENDING` (quá SLA, chưa gán nhân viên), `PROCESSING` (thiếu Serial), `READY_FOR_SHIPPING` (gắn Serial `IP16PM-Q1-SHIP-RESV02`), `READY_FOR_PICKUP`, `COMPLETED`, `PARTIALLY_RETURNED`, `RETURNED`, `CANCELLED`.

---

## CHƯƠNG 9: ĐỐI SOÁT & BÙ TRỪ LIÊN CHI NHÁNH (`/portal/settlements`)

Phân hệ **Đối Soát & Bù Trừ Dòng Tiền Liên Chi Nhánh** (`InterBranchSettlementPage.jsx`) giải quyết bài toán công nợ nội bộ giữa **Trụ sở chính (HQ)** — nơi thu hộ tiền thanh toán trực tuyến tập trung — và **Chi nhánh thực tế xuất kho bàn giao hàng**.

### 9.1. Sơ đồ luồng Bù trừ công nợ & Xử lý sai lệch

```mermaid
flowchart TD
    ORD["Hoàn tất đơn B2C / Click & Collect"] -->|paymentMethod in VNPAY, STRIPE, BANK_TRANSFER| STL["Tạo phiếu PENDING_CLEARING (COGS thực tế + 3% phí)"]
    ORD -->|POS_STORE hoặc CASH / COD| SKIP["Không tạo phiếu HQ nợ chi nhánh"]
    EXC["Đổi máy chéo chi nhánh (processPosExchange)"] --> STL2["Tạo phiếu CROSS_BRANCH_EXCHANGE"]

    STL -->|Đơn hoàn trả toàn bộ / hủy| CAN["Tự động CANCELLED"]
    STL -->|Đơn trả 1 phần PARTIALLY_RETURNED| RECALC["recalculateAfterPartialReturn (tính lại COGS & phí)"]
    STL -->|SUPER_ADMIN: Duyệt lẻ / Duyệt hàng loạt| PAID["SETTLED + mã FT + AuditLog SETTLEMENT_PAYMENT"]
    PAID -->|Chi nhánh báo chưa nhận tiền / lệch| FLAG["discrepancyReport.isFlagged = true (AuditLog)"]
    FLAG -->|SUPER_ADMIN đối soát & xử lý| RES["resolveDiscrepancy -> Đóng cờ sai lệch"]
```

### 9.2. Các điểm chuẩn hóa & API tương ứng

- **Chính xác hóa dòng tiền & giá vốn (`SettlementService.recordOrderSettlement`):**
  - Chỉ tạo phiếu khi đơn thanh toán qua kênh tập trung (`VNPAY`, `STRIPE`, `BANK_TRANSFER`) và `sourceBranchId !== fulfillingBranchId`; loại trừ hoàn toàn đơn `POS_STORE` hoặc `CASH` / COD thu tiền tại chi nhánh.
  - Tính `cogsAmount` theo giá vốn thực tế (`costPrice * quantity`) trong đơn (chỉ fallback `85%` nếu chưa có `costPrice`), tự phân loại `CLICK_AND_COLLECT_PAYOUT` / `CROSS_BRANCH_DISPATCH`, và bổ sung `recordCrossBranchExchange` cho trường hợp đổi máy chéo chi nhánh.
  - Sửa lỗi `aggregate $match` chưa cast `ObjectId` trong `getSettlements` khiến KPI tổng hợp của `BRANCH_MANAGER` bị `0`, đồng thời loại trừ phiếu `CANCELLED` khỏi `totalFulfillmentFees`.
- **Đồng bộ Hủy đơn / Hoàn trả & Duyệt hàng loạt:**
  - Gắn tự động `cancelOrderSettlement` vào `cancelOrder` / `processReturn` (khi trả toàn bộ) và `recalculateAfterPartialReturn` khi trả một phần (`PARTIALLY_RETURNED`).
  - Bổ sung API `POST /api/v1/settlements/batch-settle` (`SUPER_ADMIN`) cho phép chọn nhiều phiếu `PENDING_CLEARING` duyệt trả gộp bằng 1 mã giao dịch ngân hàng (`FT`), ghi `AuditLog` (`SETTLEMENT_PAYMENT`).
- **Phản ánh sai lệch, Tra cứu chéo & Xuất CSV toàn bộ:**
  - `POST /api/v1/settlements/:id/report-discrepancy` (Chi nhánh báo sai lệch sau khi `SETTLED`) và `PATCH /api/v1/settlements/:id/resolve-discrepancy` (`SUPER_ADMIN` đóng sai lệch), ghi đầy đủ `AuditLog`.
  - Bổ sung bộ lọc theo **Loại bù trừ**, **Trạng thái** (`PENDING_CLEARING`, `SETTLED`, `CANCELLED`), **Khoảng ngày**, Modal chi tiết, link nhảy từ `orderCode` sang `/portal/branch/orders?search=<orderCode>`, và nút **Xuất CSV (Tất cả)** (`limit: 1000`).

---

## CHƯƠNG 10: TIẾP NHẬN BẢO HÀNH & NGOẠI LỆ QUẢN LÝ (`/portal/warranty-reception`)

Phân hệ **Tiếp nhận Bảo hành & Sửa chữa** (`WarrantyReceptionPage.jsx`) phục vụ chung cho quầy, trong đó phân tách rõ đặc quyền kiểm soát rủi ro và kết xuất báo cáo cho **Quản lý Chi nhánh (`BRANCH_MANAGER`)**.

### 10.1. Các đặc quyền & điểm chuẩn hóa cho Quản lý Chi nhánh

- **Khóa bảo mật 2 lớp cho máy hết hạn bảo hành (`isSerialExpired`):**
  - Ở cả Frontend (`WarrantyReceptionPage.jsx`) và Backend (`WarrantyService.diagnoseTicket`), nhân viên `STAFF` bị chặn không được tự duyệt miễn phí `0₫` (`403 WARRANTY_EXPIRED_OVERRIDE_FORBIDDEN`) đối với thiết bị đã hết hạn bảo hành chính hãng.
  - Chỉ `BRANCH_MANAGER` hoặc `SUPER_ADMIN` mới có quyền duyệt ngoại lệ bảo hành miễn phí (`isUnderWarranty = true`) để chăm sóc khách hàng đặc biệt.
- **Can thiệp trạng thái dự phòng (`PATCH /api/v1/warranty/:id/status`):**
  - Chỉ `BRANCH_MANAGER` và `SUPER_ADMIN` được phép cập nhật trạng thái thủ công cho phiếu RMA trong các tình huống xử lý ngoại lệ.
- **Xuất CSV Phiếu Bảo Hành & Bộ lọc chuẩn dark-theme:**
  - Bổ sung nút **Xuất CSV** (chỉ hiển thị cho `isManagerOrAdmin`) kết xuất toàn bộ phiếu bảo hành đang lọc (Mã RMA, Ngày tiếp nhận, Serial, Thiết bị, Khách hàng, SĐT, Tình trạng BH, Miễn phí BH, Chi phí sửa chữa, Trạng thái, Mô tả lỗi) phục vụ đối soát cuối tháng.
