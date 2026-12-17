# BÁO CÁO TIẾN ĐỘ TUẦN 10 (23/11/2026 – 29/11/2026)

**Tên đề tài:** Nghiên cứu công nghệ MERN Stack và xây dựng website thương mại điện tử cho chuỗi cửa hàng thiết bị công nghệ.
**Mô hình triển khai:** Nền tảng bán lẻ đa kênh Omnichannel Retail Platform (Storefront B2C, Web POS, Branch Portal, HQ Admin) theo kiến trúc Modular Monolith (Backend) và Feature-based Architecture (Frontend).
**Nhóm thực hiện:**
- Nguyễn Quốc Bảo – 23110182
- Trần Nguyễn Castrol – 23110185

**Giảng viên hướng dẫn:** Nguyễn Hữu Trung
**Link GitHub Repository:** [https://github.com/Castrol-2k5/MERN-TECH-ECOMMERCE.git](https://github.com/Castrol-2k5/MERN-TECH-ECOMMERCE.git)

---

## I. MỤC TIÊU TUẦN 10 & TỔNG QUAN CÔNG VIỆC

### 1. Mục tiêu trọng tâm Tuần 10 (23/11/2026 – 29/11/2026)
- **Loại bỏ 100% dữ liệu giả lập (Mock Data Removal):** Xóa bỏ toàn bộ mock/fallback data ở phía Frontend, đảm bảo Storefront, Web POS, Branch Portal và HQ Admin vận hành hoàn toàn trên dữ liệu thật từ MongoDB.
- **Nâng cấp chuỗi nghiệp vụ Lõi HQ & Kho (Catalog, Inventory & Procurement):** Hoàn thiện quản lý Sản phẩm/Danh mục, upload ảnh thực tế, phân tách ranh giới `SERIAL` vs `QUANTITY`, nhập Excel hàng loạt, điều chuyển tồn đầu kỳ theo RBAC, và thanh toán công nợ nhà cung cấp theo FIFO kèm in phiếu nhập kho.
- **Tối ưu hóa toàn diện Web POS & Nghiệp vụ Thu ngân:** Gom nhóm biến thể sản phẩm trên POS, chuyển đổi SKU ngay trong giỏ hàng, thanh toán VietQR, tab Click & Collect trực tiếp trên POS, đổi/trả hàng 2 chiều, đồng bộ thuế VAT và nhập tiền mặt theo định dạng ngân hàng.
- **Chuẩn hóa Kiểm soát Ca trực, KPI & Chấm công Chi nhánh:** Đồng bộ quỹ tiền mặt lý thuyết và đơn hàng trong ca, bổ sung luồng duyệt hoàn tiền > 5.000.000 VNĐ, chuông cảnh báo 2 chiều, lịch phân ca dạng lưới thời gian (Google Calendar Time-Grid), check-in GPS và bộ dữ liệu seed toàn diện cho vai trò Thu ngân.

### 2. Những việc ĐÃ HOÀN THÀNH (100% Đúng kế hoạch & Vượt kỳ vọng)

#### A. Loại bỏ Mock Data & Nâng cấp Quản trị Danh mục – Kho – Mua hàng (`820eafd` -> `ffd98c3`)
- **Kết nối 100% Live Database (`820eafd`):** Gỡ bỏ toàn bộ mảng mock và fallback data ở các module client (`refactor(client): remove all mock data and connect 100% live database`), đảm bảo mọi màn hình đều truy vấn và phản ánh trạng thái thực từ API Backend.
- **Catalog & Storefront Gallery (`7981c19`):** Nâng cấp trang quản trị Sản phẩm và Danh mục phía Admin, tích hợp upload hình ảnh thực tế và gallery sản phẩm trên Storefront B2C.
- **Inventory Serial vs Quantity & Opening Stock RBAC (`6eaaa0c`):** Siết chặt ranh giới nghiệp vụ giữa hàng quản lý theo `SERIAL` (IMEI/Serial) và `QUANTITY`, hỗ trợ import Excel hàng loạt và phân quyền RBAC cho thao tác nhập tồn đầu kỳ.
- **Procurement FIFO & Receipt Print (`f6a8c74`):** Sửa lỗi tải sản phẩm trên Đơn mua hàng (PO), bổ sung thanh toán công nợ nhà cung cấp theo nguyên tắc FIFO, in phiếu nhập kho và upload danh sách Serial qua file Excel.
- **Portal Alert Stability & SUPER_ADMIN Sidebar (`ffd98c3`):** Ổn định hook polling âm thanh cảnh báo trên Portal và tái tổ chức thanh điều hướng Sidebar cho `SUPER_ADMIN`.

#### B. Trải nghiệm Web POS & Nghiệp vụ Thu ngân – Đơn hàng Chi nhánh (`caad8ef` & `fix/system-hardening-and-ux-polish`)
- **Web POS UX, Variants & VietQR (`caad8ef`):** Gom nhóm sản phẩm theo sản phẩm cha trên POS, cho phép đổi SKU/biến thể trực tiếp trong giỏ hàng, tích hợp thanh toán VietQR và bố cục 3 cột tối ưu thao tác thu ngân.
- **Tab Click & Collect & Đổi/Trả hàng 2 chiều trên POS:** Bổ sung tab Live nhận đơn Click & Collect ngay tại quầy POS, luồng đổi/trả hàng 2 chiều (Exchange/Return), đồng bộ tính thuế VAT giữa Backend và POS, cùng ô nhập tiền khách đưa định dạng chuẩn ngân hàng (tự động phân tách hàng nghìn).
- **Đồng bộ Đơn hàng Chi nhánh & Báo cáo Ca trực:** Nâng cấp `BranchOrdersPage` và `PosShiftReportPage` với hàng mở rộng dạng Accordion hiển thị chi tiết từng đơn hàng/giao dịch trong ca và bộ lọc đa tiêu chí; khắc phục sai lệch tính toán quỹ tiền mặt lý thuyết trong ca trực khi có đơn thu ngân phát sinh.

#### C. Kiểm soát Hoàn tiền > 5M, KPI Hoa hồng, Lịch phân ca Time-Grid & GPS Check-in
- **Phê duyệt Hoàn tiền & Chuông cảnh báo 2 chiều:** Thiết lập cơ chế yêu cầu Quản lý chi nhánh phê duyệt đối với giao dịch hoàn tiền vượt ngưỡng 5.000.000 VNĐ, kết hợp `ApprovalAlertBell` thông báo 2 chiều theo thời gian thực.
- **KPI & Hoa hồng nhân viên:** Hiển thị minh bạch chỉ số doanh số, số đơn, tỷ lệ hoàn thành KPI và hoa hồng tại `MyPerformancePage` (cá nhân) và `BranchStaffPage` (quản lý chi nhánh).
- **Lịch phân ca Google Calendar Time-Grid & Khóa ca POS theo GPS:** Thiết kế lại giao diện xếp ca và chấm công dạng lưới thời gian (trục dọc là khung giờ trong ngày, trục ngang là các ngày trong tuần) hỗ trợ lọc linh hoạt; tích hợp check-in GPS tại chi nhánh và khóa mở ca POS khi nhân viên chưa check-in hợp lệ.
- **Dữ liệu Seed toàn diện cho Role Thu ngân:** Bổ sung và chuẩn hóa script seed bao phủ đầy đủ ca đang mở/đã đóng, đơn tiền mặt/VietQR/VNPAY, phiếu thu chi nội bộ, đơn hoàn trả <= 5 triệu và > 5 triệu, lịch phân ca và bản ghi chấm công GPS để kiểm thử đầu-cuối.

### 3. Những việc CHƯA LÀM ĐƯỢC / CẦN KHẮC PHỤC
- **Hoàn tất hợp nhất nhánh `fix/system-hardening-and-ux-polish` vào `main`:** Cần thực hiện rà soát tổng thể các thay đổi chưa commit trên nhánh hiện tại (POS Click & Collect, Exchange/Return, `BranchOrdersPage`, `PosShiftReportPage`, KPI, Time-Grid Roster, Cashier Seed) và đóng gói thành các commit chuẩn trước khi merge.
- **Chạy lại toàn bộ regression test suite (Full Test Run):** Trong tuần này nhóm đã chạy kiểm thử tích hợp theo từng cụm nghiệp vụ trọng tâm (order flow, shift settlement, staff analytics, seed script); cần chạy toàn bộ suite kiểm thử tự động sau khi hoàn tất đóng gói commit trên nhánh.

---

## II. KẾT QUẢ THỰC HIỆN CHI TIẾT & MINH CHỨNG (ATTACH EVIDENCE)

### 1. Chuỗi Commit chuẩn mực Git trong Tuần 10 (Branch `fix/system-hardening-and-ux-polish`)

| Mã Commit | Nội dung Công việc (Commit Message) | Phạm vi Tác động |
|---|---|---|
| `820eafd` | `refactor(client): remove all mock data and connect 100% live database` | Storefront, POS, Branch Portal, Admin |
| `7981c19` | `feat(catalog): upgrade admin product/category management, image upload & storefront gallery` | Admin Catalog, Image Upload, Storefront |
| `6eaaa0c` | `feat(inventory): enforce serial vs quantity boundary, Excel bulk import & opening-stock RBAC` | Inventory Ledger, Excel Import, RBAC |
| `f6a8c74` | `feat(procurement): fix PO product loading, add FIFO debt settlement, receipt print & Excel serial upload` | Procurement PO, FIFO Debt, Receipt |
| `ffd98c3` | `fix(portal): stabilize alert audio polling hook and reorganize SUPER_ADMIN sidebar` | Portal Polling Hook, Admin Sidebar |
| `caad8ef` | `feat(pos): group products by parent, enable cart SKU switching, VietQR checkout & 3-column layout` | Web POS UI, Cart Variant, VietQR |
| *(Working Tree)* | Các tính năng POS Click & Collect, 2-sided Exchange/Return, VAT sync, Accordion `BranchOrdersPage` / `PosShiftReportPage`, >5M Approval, `MyPerformancePage`, Google Calendar Time-Grid & Cashier Seed | POS, Shifts, KPI, Roster, Seed |

### 2. Ma trận Kết quả Kiểm thử Tự động Backend (Observed Integration Runs)

Kết quả kiểm thử tích hợp được ghi nhận trực tiếp trên môi trường Node/Jest trong phiên làm việc:

| Nhóm Kiểm thử (Test Suite) | Số Test Cases | Kết quả | Thời gian / Ghi chú |
|---|---|---|---|
| `tests/integration/order-flow.test.js` | 29 / 29 passed | **PASS** | `25.184 s` (Luồng đặt hàng, tồn kho, trạng thái đơn) |
| `tests/integration/pos-shift-settlement.test.js` | 5 / 5 passed | **PASS** | Đối soát quỹ tiền mặt, thu/chi nội bộ, đóng ca POS |
| `tests/integration/staff-analytics.test.js` | 3 / 3 passed | **PASS** | Thống kê KPI, doanh số và hoa hồng nhân viên |
| `tests/integration/seed-script.test.js` | 1 / 1 passed | **PASS** | `5.839 s` (Kiểm tra tính toàn vẹn dữ liệu seed) |

### 3. Kết quả Kiểm tra Frontend Production Build
Chạy lệnh `npm --prefix code/client run build` (Vite + React):
- **Trạng thái:** Thành công (`built in 867ms` – `1.08s`, không lỗi biên dịch hay unresolved imports).
- **Quy mô bundle:** `2682 modules transformed` được đóng gói hoàn chỉnh cho cả Storefront, Web POS, Branch Portal và HQ Admin.

---

## III. 🤖 NHẬT KÝ LÀM CHỦ AI (AI USAGE LOG - TC2.3)

### 📌 Trường hợp 1: Sửa lỗi sai lệch Quỹ tiền mặt lý thuyết trong Ca trực & Dữ liệu Seed Thu ngân
- **Bối cảnh:** Khi kiểm thử màn hình `PosShiftReportPage`, ảnh chụp thực tế cho thấy ca `SHF-TODAY-Q1-OPEN` có 3 đơn hàng `CASH` nhưng số liệu "Thu bán hàng tiền mặt" và "Lý thuyết kết mặt" không khớp với tổng các đơn hiển thị trong danh sách đơn hàng phát sinh trong ca.
- **Ảo giác / Sai sót ban đầu:** Dữ liệu seed gán trạng thái hoặc thời điểm thanh toán/ghi nhận đơn `CASH` không đồng nhất với trường tích lũy tiền mặt của ca mở (`SHF-TODAY-Q1-OPEN`), khiến tổng hiển thị ở danh sách đơn (5 đơn) lệch với sổ quỹ ca.
- **Phân tích của sinh viên:** Đối chiếu từng đơn hàng trong ca (`ORD-POS-CUS-OMNI`, `ORD-POS-261020-001`, `ORD-POS-Q1-SHIFT-CASH`, `ORD-POS-Q1-SHIFT-QR`, `ORD-POS-Q1-SHIFT-VNPAY`) để phân tách chính xác đơn tiền mặt vs phi tiền mặt (`BANK_TRANSFER`, `VNPAY`), kiểm tra lại công thức: `Lý thuyết kết mặt = Quỹ đầu ca + Thu bán hàng tiền mặt + Thu nội bộ - Chi nội bộ - Hoàn trả tiền mặt - Nộp két an toàn`.
- **Refactoring của sinh viên:** Chuẩn hóa lại dữ liệu seed cho role Thu ngân và bổ sung hiển thị Accordion chi tiết từng đơn hàng ngay trong `PosShiftReportPage`, giúp kiểm tra đối soát ngay tại màn hình báo cáo ca mà không cần chuyển tab sang `BranchOrdersPage`.

### 📌 Trường hợp 2: Thiết kế lại Lịch phân ca & Chấm công từ dạng Bảng tuần cứng sang Google Calendar Time-Grid
- **Bối cảnh:** Giao diện lịch ca ban đầu hiển thị theo bảng tuần cố định với danh sách ca nhỏ ở phía dưới, gây khó quan sát khi có ca sáng, ca tối, và ca gãy (split shift) chồng lấn khung giờ, đồng thời bộ lọc xem ca bị cứng theo tuần.
- **Ảo giác / Hạn chế ban đầu:** AI đề xuất giữ layout bảng ngang truyền thống theo ngày và chỉ thêm badge tên ca, không thể hiện được khoảng thời gian thực tế trong ngày (ví dụ 08:00–12:00 và 17:00–21:00 đối với ca gãy).
- **Phân tích của sinh viên:** Yêu cầu chuyển sang cấu trúc Google Calendar Time-Grid: trục dọc là mốc giờ trong ngày, trục ngang là các ngày trong tuần, mỗi ca hiển thị thành khối theo đúng giờ bắt đầu–kết thúc, kèm bộ lọc linh hoạt theo nhân viên, loại ca và khoảng thời gian.
- **Refactoring của sinh viên:** Tái cấu trúc giao diện lịch ca và chấm công theo Time-Grid trực quan, làm rõ định nghĩa và khung giờ của ca gãy trong dữ liệu hệ thống để quản lý chi nhánh xếp ca và theo dõi chấm công GPS dễ dàng.

### 📌 Trường hợp 3: Xử lý tính nhất quán của Đổi/Trả hàng 2 chiều & Đồng bộ VAT trên Web POS
- **Bối cảnh:** Khi triển khai luồng đổi/trả hàng tại quầy POS (với 2 trường hợp: đơn hoàn trả <= 5.000.000 VNĐ xử lý trực tiếp và > 5.000.000 VNĐ cần quản lý duyệt), cần đảm bảo tổng tiền hoàn/bù trừ chênh lệch khớp với công thức tính thuế VAT ở Backend.
- **Ảo giác của AI:** Ban đầu phần tính toán tạm tính ở Frontend POS tách VAT khác với logic tính đơn hàng phía Backend, dễ dẫn đến chênh lệch vài đồng làm tròn hoặc sai ngưỡng kiểm tra 5.000.000 VNĐ.
- **Phân tích của sinh viên:** Áp dụng nguyên tắc "Backend là nguồn chân lý duy nhất" cho tính toán thuế VAT và tổng thanh toán/hoàn trả; đồng bộ công thức hiển thị trên POS với Backend và thêm định dạng nhập tiền mặt kiểu ngân hàng để hạn chế sai sót nhập liệu của thu ngân.
- **Refactoring của sinh viên:** Đồng bộ VAT giữa POS và Backend, kết hợp `ApprovalAlertBell` thông báo 2 chiều khi thu ngân gửi yêu cầu hoàn tiền > 5 triệu và khi quản lý phê duyệt/từ chối.

### 📌 Trường hợp 4: Xác thực dữ liệu kiểm thử & Thực tế báo cáo tiến độ (Audit Evidence Integrity)
- **Bối cảnh:** Trong quá trình tổng hợp báo cáo tiến độ tuần 10, cần đối chiếu giữa mã nguồn thực tế, lịch sử commit Git và kết quả test chạy được.
- **Ảo giác của AI:** Có xu hướng viết mẫu báo cáo chung chung ở thư mục gốc (`BAO_CAO_TUAN_10.md`) thay vì bám theo mẫu chuẩn của nhóm trong thư mục `docs/`, hoặc suy đoán số lượng test tổng thể khi chưa chạy toàn bộ suite.
- **Phân tích của sinh viên:** Yêu cầu di chuyển và chuẩn hóa báo cáo về đúng thư mục `docs/` theo cấu trúc 5 phần của `BAO_CAO_TIEN_DO_TUAN_9.md`, chỉ trích dẫn đúng các commit hash (`820eafd` đến `caad8ef`) và kết quả chạy test/build thực tế đã quan sát.
- **Refactoring của sinh viên:** Loại bỏ file nhầm vị trí ở root, xuất lại đúng bộ đôi `docs/BAO_CAO_TIEN_DO_TUAN_10.md` và `docs/BÁO CÁO TIẾN ĐỘ TUẦN 10.docx` với số liệu kiểm chứng minh bạch.

---

## IV. BẢNG ĐỐI CHIẾU TIÊU CHÍ RUBRIC KHOA CNTT (TỰ ĐÁNH GIÁ)

| Tiêu chí | Mô tả Đánh giá Mức Xuất sắc | Minh chứng Thực tế Tuần 10 | Trạng thái |
|---|---|---|---|
| **TC2.1 - Thực thi Kế hoạch & Scope** | Hoàn thành 100% tính năng trọng tâm theo đúng tiến độ tuần. | Gỡ 100% mock data (`820eafd`), hoàn thiện Catalog/Inventory/Procurement, POS VietQR/Click & Collect/Exchange, Shifts/KPI/Time-Grid Roster & Cashier Seed. | **Đạt** |
| **TC2.2 - Chất lượng Kiến trúc & Code** | Áp dụng ranh giới nghiệp vụ rõ ràng, tái sử dụng component, không trộn dữ liệu giả. | Phân tách `SERIAL` vs `QUANTITY`, FIFO công nợ PO, đồng bộ VAT Backend-POS, tách module `BranchOrdersPage`, `PosShiftReportPage`, `MyPerformancePage`. | **Đạt** |
| **TC2.3 - Làm chủ AI (AI Mastery)** | Nhận diện và khắc phục lỗ hổng logic, sai lệch tính toán, chuẩn hóa UX thực tế. | Lưu trữ đầy đủ 4 Case Study thực tế trong mục III (Quỹ ca trực, Lịch Time-Grid, VAT & >5M Approval, Audit Evidence). | **Đạt** |
| **TC2.4 - Kiểm thử & Độ tin cậy** | Các luồng tích hợp trọng tâm và build production chạy thông suốt. | Pass `order-flow.test.js` (29/29), `pos-shift-settlement.test.js` (5/5), `staff-analytics.test.js` (3/3), `seed-script.test.js` (1/1) và Vite build (`2682 modules`). | **Đạt** |
| **TC2.5 - Quản trị Phiên bản (Git)** | Commit rõ ràng theo conventional commits, tách nhánh tính năng an toàn. | Chuỗi 6 commit sạch (`820eafd` -> `caad8ef`) trên nhánh `fix/system-hardening-and-ux-polish`; đang chuẩn bị đóng gói phần working tree. | **Đạt (95%)** |
| **TC2.6 - Đóng gói & Tài liệu** | Báo cáo tuần chuẩn cấu trúc khoa CNTT, xuất đầy đủ Markdown và DOCX. | Hoàn thiện `docs/BAO_CAO_TIEN_DO_TUAN_10.md` và `docs/BÁO CÁO TIẾN ĐỘ TUẦN 10.docx`. | **Đạt** |

---

## V. KẾ HOẠCH HÀNH ĐỘNG TUẦN 11 (30/11/2026 – 06/12/2026)

1. **Đóng gói Commit & Merge nhánh `fix/system-hardening-and-ux-polish`:** Phân tách các thay đổi còn lại trên working tree (POS Click & Collect, Exchange/Return, Shifts/KPI, Time-Grid Roster, Cashier Seed) thành các commit chuẩn và chạy toàn bộ bộ test Backend + Build Frontend trước khi merge.
2. **Kiểm thử UAT đầu-cuối theo kịch bản Role Thu ngân & Quản lý chi nhánh:** Thực hiện test trực tiếp trên giao diện với dữ liệu Cashier Seed vừa chuẩn hóa (Mở ca GPS -> Bán hàng tiền mặt/VietQR -> Click & Collect -> Đổi/trả <= 5M & > 5M có phê duyệt -> Đóng ca & Đối soát két).
3. **Hoàn thiện luồng Storefront B2C & Tổng kiểm tra phân quyền RBAC:** Rà soát toàn bộ 4 phân hệ (Storefront, Web POS, Branch Portal, HQ Admin) để đảm bảo không còn lỗi hiển thị, sai lệch quyền truy cập hoặc bất đồng bộ tồn kho giữa các chi nhánh.
4. **Chuẩn bị tài liệu nghiệm thu & Demo hệ thống:** Cập nhật sơ đồ kiến trúc, kịch bản demo bảo vệ và tổng hợp số liệu kiểm thử toàn diện cho báo cáo tổng kết.
