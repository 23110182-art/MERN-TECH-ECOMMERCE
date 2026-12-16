# TÀI LIỆU LUỒNG NGHIỆP VỤ CHI TIẾT — ROLE KHÁCH HÀNG & STOREFRONT (`CUSTOMER`)

**Hệ thống:** TechOne Omnichannel Retail Platform (MERN Stack)  
**Phạm vi:** Toàn bộ các phân hệ Storefront & Tài khoản Khách hàng (`CUSTOMER`)  
**Cập nhật lần cuối:** 10/12/2026

---

## Mục Lục Kiểm Toán Nghiệp Vụ
1. **Nhóm 1 – Khám phá, Chọn chi nhánh & Mua sắm (`/`, `/category/:slug`, `/product/:slug`, `/compare`)** *(Đã kiểm toán & chuẩn hóa)*
2. **Nhóm 2 – Giỏ hàng & Thanh toán Đa kênh (`/cart`, `/checkout`, `/checkout/success`)** *(Đã kiểm toán & chuẩn hóa)*
3. **Nhóm 3 – Tra cứu Công khai (`/order-tracking`, `/warranty-check`)** *(Đã kiểm toán & chuẩn hóa)*
4. **Nhóm 4 – Tài khoản Khách hàng, Đánh giá & Hậu mãi (`/account/profile`, `/account/orders`, `/account/orders/:id`, Auth)** *(Đã kiểm toán & chuẩn hóa)*

---

## NHÓM 1: KHÁM PHÁ, CHỌN CHI NHÁNH & MUA SẮM

### 1.1. Điều hướng & Bộ lọc Storefront
- **Mega Menu 2 cấp & Ghim tra cứu (`StorefrontLayout.jsx`)**:
  - Danh mục hiển thị phân cấp danh mục gốc (`rootCategories`) kèm danh mục con (`subCategoriesByParent`) theo dạng Mega Menu, thay cho thanh cuộn ngang đơn cấp.
  - Hai liên kết **Tra cứu đơn hàng** (`/order-tracking`) và **Tra cứu bảo hành** (`/warranty-check`) được ghim cố định ngoài vùng cuộn để truy cập nhanh.
- **Lọc chi nhánh bán hàng**:
  - Header (`StorefrontLayout.jsx`) và banner tìm chi nhánh (`ClickAndCollectBanner.jsx`) chỉ hiển thị các chi nhánh bán lẻ thực tế, loại bỏ kho tổng (`isHeadquarter` / `BR-HQ`).
  - Khi người dùng đổi chi nhánh ở Header hoặc chọn chi nhánh ở `ClickAndCollectBanner`, trạng thái được đồng bộ qua `localStorage` (`techone_selected_branch`) và sự kiện `techone-branch-changed`.
- **Đồng bộ Slug danh mục**:
  - Chuẩn hóa các slug danh mục ở `CategoryHighlights.jsx`, `StorefrontLayout.jsx` footer và `CategoryPage.jsx` (`/category/all` và các slug danh mục con).

### 1.2. Đánh giá công khai trên Trang Chi tiết Sản phẩm
- **API Backend**: `GET /api/v1/reviews/product/:productId` (`review.routes.js`, `review.controller.js`, `review.service.js`).
- **Frontend**: `reviewService.js` + `ProductDetailPage.jsx` hiển thị điểm trung bình, tổng số đánh giá, phân bố sao và danh sách nhận xét thật từ khách hàng đã hoàn tất đơn (thay thế số liệu hardcode trước đây).

---

## NHÓM 2: GIỎ HÀNG & THANH TOÁN ĐA KÊNH

```mermaid
flowchart LR
    CART["CartPage (/cart)"] -->|Chọn chi nhánh & previewCart| CHK["CheckoutPage (/checkout)"]
    CHK -->|DELIVERY hoặc CLICK_COLLECT| PAY{Thanh toán}
    PAY -->|CASH / BANK_TRANSFER| SUC["CheckoutSuccessPage (/checkout/success)"]
    PAY -->|VNPAY| VNP["VNPay Gateway -> Return"] --> SUC
```

- **Loại bỏ Kho tổng khỏi lựa chọn chi nhánh**: `CartPage.jsx` và `CheckoutPage.jsx` lọc bỏ `isHeadquarter` / `BR-HQ`.
- **Đồng bộ chi nhánh nhận hàng (`CLICK_COLLECT`)**: Dùng chung key `techone_selected_branch` (JSON) và sự kiện `techone-branch-changed` giữa `StorefrontLayout.jsx`, `CartPage.jsx` và `CheckoutPage.jsx`.
- **Kiểm tra tồn kho thời gian thực trước khi đặt**: `CheckoutPage.jsx` gọi `cartService.previewCart` để cảnh báo thiếu hàng tại chi nhánh đang chọn đối với phương thức `CLICK_COLLECT`.
- **Trang thành công (`CheckoutSuccessPage.jsx`)**: Nhận diện đúng cả `fulfillmentMethod === 'CLICK_COLLECT'` (bên cạnh `orderType`) để hiển thị hướng dẫn nhận máy tại quầy.

---

## NHÓM 3: TRA CỨU CÔNG KHAI

### 3.1. Tra cứu đơn hàng (`/order-tracking` — `OrderTrackingPage.jsx`)
- Khách hàng nhập **Mã đơn hàng** + **Số điện thoại** để tra cứu đơn mà không cần đăng nhập.
- Chuẩn hóa hiển thị lỗi đọc từ `err?.response?.data?.error?.message || err?.response?.data?.message`.
- Hỗ trợ đầy đủ tiến trình stepper và badge cho `READY_FOR_PICKUP` (Click & Collect), `PARTIALLY_RETURNED`, và `RETURNED`.
- Nhận diện `isClickAndCollect` dựa trên cả `fulfillmentMethod === 'CLICK_COLLECT'`.

### 3.2. Tra cứu bảo hành điện tử (`/warranty-check` — `WarrantyCheckPage.jsx`)
- Hỗ trợ tra cứu theo **Serial/IMEI** (`?serial=...`) hoặc **Mã phiếu bảo hành RMA + SĐT** (`?ticket=...`).
- Khi tra cứu theo phiếu RMA (`handleSearchRma`), hệ thống gọi thêm `warrantyService.verifySerial(ticket.serialNumber)` để hiển thị `saleDate`, `warrantyEndDate`, `daysRemaining` thực tế từ bản ghi `Serial`.
- Khi khách duyệt/từ chối báo giá sửa chữa (`handleApproveQuotation`) trên URL `?ticket=...`, luồng giữ nguyên ngữ cảnh tra cứu RMA (`handleSearchRma`) thay vì chuyển sang `?serial=...`.

---

## NHÓM 4: TÀI KHOẢN KHÁCH HÀNG, ĐÁNH GIÁ & HẬU MÃI

### 4.1. Hồ sơ, Sổ địa chỉ & Thiết bị bảo hành (`/account/profile` — `ProfilePage.jsx`)
- **Bảo toàn phiên đăng nhập khi cập nhật**: Lưu thông tin cá nhân và thao tác Sổ địa chỉ (thêm/sửa/xóa/đặt mặc định) truyền đúng `accessToken` từ Redux (`state.auth.accessToken`) vào `setCredentials`, không làm mất trạng thái `isAuthenticated`.
- **Luồng kích hoạt bảo hành điện tử (e-Warranty)**:
  - Hệ thống tự động kích hoạt bảo hành **12 tháng** trên `Serial` (`status = 'SOLD'`, `soldAt`, `warrantyEndDate`) ngay khi nhân viên xác nhận hoàn tất thanh toán tại quầy (`createPosOrder`) hoặc hoàn tất bàn giao đơn Online (`completeOrder`, phân quyền `STAFF` / `BRANCH_MANAGER` / `SUPER_ADMIN`). Khách hàng không cần bấm xác nhận kích hoạt thủ công.
  - Tab **Thiết bị & Bảo hành điện tử** trên `ProfilePage.jsx` loại bỏ đơn `CANCELLED` / `RETURNED`, đồng thời phân biệt rõ:
    - Đơn `COMPLETED` / `PARTIALLY_RETURNED`: hiển thị badge **`Bảo hành chính hãng`** (hoặc `Hết hạn bảo hành`), ngày kích hoạt, hạn bảo hành 12 tháng và nút **`Yêu cầu BH / Hỗ trợ`**.
    - Đơn đã gán Serial nhưng chưa hoàn tất bàn giao (`READY_FOR_SHIPPING`, `READY_FOR_PICKUP`, `SHIPPING`): hiển thị badge **`Chờ bàn giao — kích hoạt khi nhận máy`**.

### 4.2. Lịch sử đơn hàng, Chi tiết đơn & Đánh giá (`/account/orders`, `/account/orders/:id`)
- **`OrdersPage.jsx`**: Bổ sung tab **`Đổi trả / Hoàn tiền`** (`RETURNED`, `PARTIALLY_RETURNED`), bổ sung `READY_FOR_PICKUP` và `SHIPPING` vào tab **`Đang xử lý / Vận chuyển`**, cùng đầy đủ badge tiếng Việt.
- **`OrderDetailPage.jsx`**:
  - `getStepProgress` hỗ trợ `READY_FOR_PICKUP` (bước 3) và `PARTIALLY_RETURNED` / `RETURNED` (bước 4).
  - Stepper thay đổi nhãn linh hoạt theo `CLICK_COLLECT` (*Sẵn sàng nhận tại quầy* / *Đã nhận máy*) hoặc `DELIVERY`.
  - Hiển thị đúng badge trạng thái cho `READY_FOR_PICKUP`, `SHIPPING`, `PARTIALLY_RETURNED`, `RETURNED`.
- **Đánh giá & Hỗ trợ hậu mãi**:
  - Khách hàng gửi đánh giá sao + tags + nhận xét cho đơn `COMPLETED` / `PARTIALLY_RETURNED` (nối trực tiếp KPI nhân viên phục vụ).
  - Khách hàng gửi yêu cầu Bảo hành / Đổi trả / Khiếu nại qua `CustomerSupportModal` tại trang Hồ sơ hoặc Chi tiết đơn hàng.

---

## Dữ Liệu Kiểm Thử (`seed.js` & `seedExpansion.js`)
- Tài khoản khách hàng mẫu: `customer@gmail.com` / `0909000005` (mật khẩu `123456`), kèm 2 địa chỉ mẫu trong `addresses`.
- Tập đơn hàng đa trạng thái gắn `customerUser._id`:
  - `ORD-B2C-CUS-UNREV-01` (`COMPLETED`, chưa đánh giá, Serial `IP16PM-CUS-UNREVIEWED-01`)
  - `ORD-B2C-CUS-SHIP-01` (`SHIPPING`, Serial `IP16PM-CUS-SHIPPING-01`)
  - `ORD-B2C-CUS-PARTRET-01` (`PARTIALLY_RETURNED`, giữ Serial `IP16PM-CUS-PARTRET-01`, hoàn 1 chuột)
  - `ORD-B2C-CUS-RET-01` (`RETURNED`, `CLICK_COLLECT`, `REFUNDED`, Serial `IP16PM-CUS-RET-01` trạng thái `DEFECTIVE`)
  - Cùng các đơn `PENDING`, `PROCESSING`, `READY_FOR_SHIPPING`, `READY_FOR_PICKUP`, `CANCELLED` và đơn `COMPLETED` đã đánh giá (`ORD-B2C-CUS-DONE`, `ORD-POS-CUS-OMNI`).
