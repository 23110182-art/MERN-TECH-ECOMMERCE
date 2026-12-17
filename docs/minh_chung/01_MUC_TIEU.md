# MỤC 1: MỤC TIÊU ĐỀ TÀI
> **Phục vụ tiêu chí Rubric:** TC1 — Tính thực tiễn của đề tài và sự hiểu biết về vấn đề (10 điểm)  
> **Trạng thái:** 🟡 Đã soạn khung chuẩn — Cần xác nhận số liệu khảo sát thực tế (số phiếu / biên bản phỏng vấn).

---

## 1. Nội dung chuẩn để nhập trực tiếp lên `projects-fit.hcmute.edu.vn`

*(Đáp ứng yêu cầu: mỗi mục tiêu một dòng, cụ thể, kiểm tra được; không viết chung chung)*

- Xây dựng nền tảng thương mại điện tử đa kênh hợp nhất (Omnichannel) bằng MERN Stack cho chuỗi cửa hàng thiết bị công nghệ với **4 vai trò người dùng**: Khách hàng (Customer), Nhân viên quầy (POS Staff), Quản lý chi nhánh (Branch Manager) và Quản trị chuỗi (Super Admin / HQ).
- Xây dựng cơ chế lưu trữ và lọc sản phẩm theo **cấu hình kỹ thuật động** (Dynamic Schema) bằng MongoDB cho các nhóm thiết bị khác nhau (Laptop, PC, Linh kiện, Phụ kiện) và hỗ trợ so sánh trực quan thông số giữa nhiều sản phẩm.
- Xây dựng hệ thống **quản lý tồn kho đa chi nhánh theo thời gian thực** kết hợp xử lý tranh chấp giao dịch đồng thời (MongoDB Atomic Operations) để ngăn chặn bán vượt tồn kho (Zero Overselling) giữa kênh Web B2C và quầy POS.
- Xây dựng hệ thống **quản lý vòng đời mã định danh Serial/IMEI** khép kín (`IN_STOCK` → `RESERVED` → `SOLD` → `WARRANTY` → `TRANSIT`) phục vụ xuất bán tại quầy, luân chuyển nội bộ và tra cứu bảo hành điện tử (e-Warranty).
- Xây dựng **phân hệ Web POS tại quầy** hỗ trợ quét mã vạch qua thiết bị phần cứng/bàn phím, quản lý ca làm việc két tiền mặt (mở ca, thu/chi, bàn giao, chốt ca), đổi/trả hàng hoàn tiền và in hóa đơn/phiếu bàn giao khổ nhiệt K80.
- Tích hợp **luồng đặt hàng trực tuyến (B2C Checkout)** hỗ trợ giao tận nơi hoặc nhận tại chi nhánh (Click & Collect) và thanh toán qua cổng **VNPay Sandbox** có xác thực chữ ký HMAC-SHA512.
- Xây dựng hệ thống **kiểm thử tự động** (Jest + Supertest) đạt độ phủ dòng lệnh **≥ 70%** trên các mô-đun cốt lõi và triển khai quy trình **CI/CD** qua GitHub Actions lên môi trường demo công khai.

---

## 2. Minh chứng tính thực tiễn & hiểu biết vấn đề (Đáp ứng Mức 5 – TC1)

### 2.1. Kiểm chứng nhu cầu thực tế (Khảo sát & Phỏng vấn)
- **Form khảo sát trực tuyến đã triển khai:** [Google Form Khảo sát nhu cầu mua sắm thiết bị công nghệ](https://docs.google.com/forms/d/e/1FAIpQLSfmQ0mdVcos8phe0_KOve9C-nEW-wFnnB1b37VPLrJ5widahQ/viewform?usp=sharing&ouid=118214712236023267065)
- **3 nhóm đối tượng / bên liên quan (Personas):**
  1. *Khách hàng cá nhân:* Cần lọc cấu hình chi tiết, so sánh thông số, kiểm tra tồn kho tại chi nhánh gần nhất, tra cứu bảo hành theo Serial/IMEI.
  2. *Nhân viên bán hàng & vận hành kho:* Cần giao diện POS tốc độ cao, quét mã vạch, quản lý ca két và xử lý Serial/IMEI không lệch số liệu giữa quầy và online.
  3. *Quản lý chi nhánh & Quản trị chuỗi (HQ):* Cần báo cáo doanh thu theo chi nhánh, luân chuyển tồn kho (Stock Transfer), phân quyền RBAC và kiểm soát nhật ký hệ thống (Audit Trail).
- **Số liệu khảo sát / phỏng vấn thực tế:** `[Cần bổ sung: Tổng số phiếu khảo sát thu được (khuyến nghị ≥ 30 phiếu) hoặc tóm tắt biên bản phỏng vấn ≥ 3 bên liên quan]`

### 2.2. Phân tích & So sánh với các giải pháp hiện có (≥ 3 giải pháp)
*(Tổng hợp từ [README.md](../../README.md#L63-L77))*

| Tiêu chí | Sàn TMĐT (Shopee, TikTok Shop) | WordPress + WooCommerce | Shopify (SaaS) | Giải pháp đề xuất (MERN Omnichannel) |
| :--- | :--- | :--- | :--- | :--- |
| **Quản lý Serial/IMEI & e-Warranty** | Không hỗ trợ (chỉ quản lý cấp SKU) | Cần plugin thứ 3, dễ xung đột | Phụ thuộc app ERP trả phí cao | **Tích hợp sẵn** State Pattern theo từng Serial/IMEI |
| **Tồn kho đa chi nhánh + POS** | Khó đồng bộ POS tại quầy | Nghẽn SQL khi đồng bộ real-time | Giới hạn chi nhánh theo gói | **Real-time** + Atomic `$inc` chống Overselling |
| **Lưu thuộc tính cấu hình động** | Giới hạn cấp phân loại | EAV Model trong SQL chậm | Giới hạn 3 options / 100 variants | **Flexible Schema** trên MongoDB |
| **Chi phí & Làm chủ dữ liệu** | Phí sàn 5–15%, không sở hữu data | Tốn phí plugin & bảo trì | Phí thuê bao + phí giao dịch | **Làm chủ 100%** mã nguồn & dữ liệu |

### 2.3. Bộ KPI nghiệp vụ định lượng đã chốt (≥ 5 KPI)
1. Thời gian phản hồi API trung bình: $T_{\text{avg}} < 200\text{ms}$.
2. Tỷ lệ sai lệch tồn kho / bán vượt tồn kho (Overselling): $0\%$.
3. Độ phủ kiểm thử tự động các mô-đun cốt lõi: $\ge 70\%$ Statements.
4. Tỷ lệ lỗi ESLint còn tồn trên mã nguồn sản phẩm: $0\text{ errors}$.
5. Thời gian đóng gói Frontend Production (`vite build`): $< 3.0\text{s}$.
