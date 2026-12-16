# Hướng dẫn nghiệm thu năm phân hệ TechOne

Dùng cơ sở dữ liệu thử nghiệm. Máy chủ cần MongoDB replica set cho giao dịch giữ tồn, giữ lượt ưu đãi và hủy đơn hết hạn. Cấu hình Docker Compose của dự án có replica set `rs0`. Kết nối backend vào cơ sở dữ liệu thử nghiệm trước khi dùng seed. [Docker Compose](../docker-compose.yml)

## Luồng test xuyên suốt tại chi nhánh Q1

### Khởi động bản demo

Mở hai cửa sổ PowerShell. Cửa sổ backend chạy từ thư mục `code/server`.

```powershell
npm.cmd run dev:demo
```

Lệnh khởi tạo một MongoDB replica set tạm, nạp mẫu và nghe trên cổng 5000. Lần đầu có thể tải MongoDB nếu chưa có bản 8.2.6 trong bộ nhớ đệm. Dữ liệu demo được tạo lại khi dừng và chạy lại lệnh.

Cửa sổ frontend chạy từ thư mục `code/client`.

```powershell
npm.cmd run dev -- --port 5173 --strictPort
```

Mở [TechOne demo](http://localhost:5173/login) và dùng mật khẩu `123456` cho các tài khoản dưới đây. Khi đổi vai trò, đăng xuất hoặc dùng các hồ sơ trình duyệt riêng.

| Tài khoản | Vai trò |
| --- | --- |
| `admin@techstore.com` | Thiết lập ưu đãi, điểm và xem nhật ký |
| `customer@gmail.com` | Đặt đơn, tra cứu và đổi điểm |
| `staff.q1@techstore.com` | Đóng gói hoặc bán tại POS |
| `manager.q1@techstore.com` | Điều phối, hủy đơn và xác nhận COD |
| `shipper.q1@techstore.com` | Nhận và giao đơn |
| `manager.tduc@techstore.com` | Kiểm tra giới hạn liên chi nhánh |

Sản phẩm [Điện thoại Demo TechOne](http://localhost:5173/product/dien-thoai-demo-techone) có giá **1.000.000 đồng**, SKU `DEMO-PHONE` và sáu máy tại Q1. Các Serial demo từ `DEMO-Q1-1` đến `DEMO-Q1-6`.

### A. Từ đặt đơn có mã đến đối soát và đổi điểm

| Bước | Người thao tác và việc cần làm | Kết quả cần thấy |
| --- | --- | --- |
| 1 | **Admin** mở **Mã giảm giá và khuyến mãi**. Tạo chương trình **Tự động** giảm cố định **50.000 đồng** và mã **DEMO100** giảm **100.000 đồng**, tổng lượt dùng là **1**. Đặt cả hai đang hoạt động, thời gian bao trùm lúc test, phạm vi Q1, kênh Online và POS. Chọn danh mục **Thiết bị nghiệm thu** nếu muốn giới hạn riêng sản phẩm mẫu. | Chương trình xuất hiện trên trang chủ trong giờ chạy. Mã xuất hiện trên trang quản trị. |
| 2 | **Admin** vào **Tích điểm và phần thưởng**, bật chương trình với **100.000 đồng = 1 điểm**, đơn tối thiểu **0 đồng**. Tạo phần thưởng cần **5 điểm**, giảm **120.000 đồng**, hạn **7 ngày**, đơn tối thiểu **0 đồng**. | Chương trình và phần thưởng đều đang hoạt động. |
| 3 | **Khách** chọn chi nhánh Q1, mua một máy demo, chọn **Giao tận nơi**, **COD**. Xem tổng trước rồi nhập `DEMO100` và đặt đơn. Ghi lại mã đơn và số điện thoại dùng khi đặt. | Trước khi nhập mã là **950.000 đồng**, sau khi áp mã là **900.000 đồng**. Tồn khả dụng Q1 từ **6 xuống 5**. Đơn chờ xử lý, điểm vẫn **0**, mã hết lượt cho đơn khác. |
| 4 | **Nhân viên Q1** vào **Đơn hàng chi nhánh**, tìm theo mã, đóng gói và gán `DEMO-Q1-1`. **Quản lý Q1** vào **Giao hàng và COD**, phân công **Shipper Demo Q1**. | Đơn sẵn sàng giao, sau đó có mã vận đơn và người giao. Serial đã được giữ cho đơn. |
| 5 | **Shipper** đăng nhập, chọn **Xác nhận đã nhận hàng** rồi **Xác nhận giao thành công**. Thử nhập sai **899.000 đồng** trước, sau đó nhập đúng **900.000 đồng**. | Số sai bị từ chối. Sau xác nhận đúng, đơn đã giao, bảo hành bắt đầu, khách nhận **9 điểm** và chi nhánh thấy COD đang chờ nộp. |
| 6 | **Quản lý Q1** mở **Dòng tiền chi nhánh**, lọc theo mã đơn. Vào **Giao hàng và COD**, xác nhận nộp đủ **900.000 đồng** với chứng từ `COD-DEMO-001`. Sau đó xem lại dòng tiền theo cùng mã đơn. | Trước khi nộp chỉ có **Shipper thu COD +900.000** cho đơn. Sau khi nộp có thêm hai dòng **Shipper nộp −900.000** và **Chi nhánh nhận +900.000**. Tổng thu bên ngoài của đơn vẫn là **900.000 đồng**. |
| 7 | **Admin** mở **Nhật ký & Kiểm toán**, tìm mã đơn hoặc vận đơn. **Quản lý Thủ Đức** thử tìm đơn Q1 trong màn hình giao hàng và dòng tiền. | Admin thấy đóng gói, phân công, xác nhận giao và nộp COD gắn với người thực hiện. Quản lý Thủ Đức không thấy vận đơn hoặc chứng từ của Q1. |
| 8 | **Khách** vào **Điểm và phần thưởng**, đổi **5 điểm**, sao chép mã mới và áp vào một đơn khác của cùng mặt hàng tại Q1. Đặt đơn COD rồi yêu cầu **Quản lý Q1** hủy trước khi đóng gói. | Ví còn **4 điểm**. Giá đơn thứ hai **880.000 đồng**. Sau hủy, tồn Q1 trở lại **5**, mã đổi thưởng có thể dùng lại và điểm không tăng. |

### B. Các nhánh cần kiểm tra thêm

| Tình huống | Cách thao tác | Kết quả cần thấy |
| --- | --- | --- |
| **Giao thất bại và hoàn kho** | Tạo đơn COD mới, dùng Serial `DEMO-Q1-2`. Shipper nhận hàng rồi chọn **Ghi nhận giao thất bại**. Quản lý thử hoàn với Serial sai, sau đó nhập đúng và xác nhận đủ hàng nguyên vẹn. | Serial sai bị chặn, tồn không tăng. Lần xác nhận đúng trả lại một máy. Đơn hủy, không sinh COD hay điểm. |
| **Mua tại POS** | Thu ngân Q1 mở ca nếu cần. Tìm SKU `DEMO-PHONE`, dùng Serial còn tồn, gắn SĐT của khách từ hồ sơ và thu tiền mặt. Sau đó xem phiếu, ví điểm và dòng tiền. | Chương trình tự động giảm **50.000 đồng**, thu **950.000 đồng**. Tồn giảm một máy, khách đủ điều kiện nhận **9 điểm**, dòng tiền vào két thu ngân. |
| **Hoàn đơn đã giao** | Trong phạm vi dữ liệu demo, dùng Đổi/Trả tại POS cho đơn giao ở bước A, chọn đúng Serial và hoàn theo giá đã trả. | Chứng từ hoàn **900.000 đồng**, điểm của đơn giao bị thu hồi. Nếu khách đã dùng 5 điểm và chưa mua thêm, số dư còn **−5**. Khách chưa thể đổi tiếp cho đến khi đủ điểm trở lại. |
| **Đơn VNPay chưa thanh toán** | Tạo đơn nhận tại cửa hàng với VNPay. Dừng ở màn hình thanh toán. Thử bàn giao ở POS, rồi kiểm lại sau hạn giữ hàng 30 phút và một lượt xử lý định kỳ. | POS chặn bàn giao. Khi hệ thống hủy hết hạn, tồn và lượt ưu đãi đang giữ được trả lại. Ca này không cần chuyển tiền thật. |
| **Mã và chiến dịch không hợp lệ** | Nhập mã sai, thử mã đã hết lượt hoặc tạm dừng chương trình. Với mã riêng của thành viên, thử nhập từ tài khoản khác. | Website báo điều kiện không đạt hoặc cập nhật lại tổng. Đơn bị từ chối không làm trừ tồn hoặc giữ lượt. |

Luồng tự động trong repo xác minh đặt đơn có mã, giao COD, ghi sổ, đổi điểm và hủy đơn với các tài khoản khác nhau. Các kiểm thử riêng xác minh hoàn tiền lặp, trả hàng theo Serial và ngăn ghi trùng. [Luồng tích hợp](../code/server/tests/integration/delivery.test.js) · [Kiểm thử dòng tiền](../code/server/tests/integration/cashflow.test.js)

## 1. Giao hàng và COD

1. Super Admin vào **Chi nhánh & RBAC**, tạo tài khoản vai trò **Shipper** và gắn đúng chi nhánh.
2. Khách tạo đơn **Giao tận nơi**. Nhân viên chi nhánh mở đơn, chuẩn bị hàng, gán đúng Serial/IMEI và chuyển sang **Sẵn sàng giao**.
3. Trong **Giao hàng và COD** tại `/portal/delivery`, điều phối viên phân công đơn cho shipper cùng chi nhánh. Đơn trả trước phải có trạng thái đã thanh toán trước khi phân công.
4. Shipper đăng nhập, mở nhiệm vụ được giao, nhận hàng và cập nhật giao thành công hoặc thất bại. Trang tra cứu của khách hiển thị mã vận đơn và tiến độ công khai.
5. Với COD, shipper xác nhận đúng số tiền thu. Sau đó người có quyền tại chi nhánh đối chiếu tiền đã nhận, nhập mã chứng từ và xác nhận nộp COD. Bảng dòng tiền thể hiện tiền ở shipper trước khi nộp và tiền vào két chi nhánh sau khi tất toán.
6. Khi giao thất bại, điều phối viên có thể giao lại. Nếu nhận hàng hoàn, nhân viên kiểm đủ Serial và xác nhận kiện hàng nguyên vẹn trước khi nhập lại tồn. Hàng hỏng hoặc thiếu chuyển cho quản lý kho xử lý. Với hàng trả trước, người có quyền hoàn tiền qua kênh thực tế, sau đó nhập tham chiếu chứng từ vào TechOne.

**Nghiệm thu** bằng đơn COD giao thành công, đơn trả trước giao thất bại và hai lần xác nhận nộp cùng một khoản. Kiểm tra shipper chỉ thấy nhiệm vụ của mình. [Kiểm thử giao hàng](../code/server/tests/integration/delivery.test.js)

## 2. Mã giảm giá

1. Super Admin vào **Mã giảm giá và khuyến mãi** tại `/portal/admin/promotions`, chọn loại **Mã giảm giá**.
2. Nhập mã, mức giảm tiền hoặc phần trăm, trần giảm nếu cần, giá trị tối thiểu, thời gian, phạm vi chi nhánh, kênh Online/POS, danh mục hoặc SKU. Có thể giới hạn tổng lượt và lượt theo khách.
3. Chuyển sang hoạt động. Ở checkout hoặc POS, nhập mã và chọn **Áp dụng**. Mức giảm và lý do từ chối hiện cạnh ô nhập. Máy chủ tính lại giá khi tạo đơn.
4. Mỗi đơn lưu mã hoặc ưu đãi đã áp dụng và số tiền giảm theo dòng. Lượt được giữ lúc tạo đơn và xác nhận khi thanh toán hoặc hoàn tất theo luồng đơn. Hủy đơn giải phóng lượt chưa sử dụng. Đơn VNPay mới bị hủy sau 30 phút chờ thanh toán, đồng thời hoàn tồn và nhả lượt chưa sử dụng.

**Nghiệm thu** bằng mã sai chi nhánh, mã hết hạn, hai đơn tranh lượt cuối, đơn thiếu tồn và đơn VNPay hết hạn. Xem thống kê sử dụng tại portal. [Kiểm thử vòng đời ưu đãi](../code/server/tests/integration/promotion-lifecycle.test.js)

## 3. Chương trình giảm giá

1. Cùng màn hình quản trị ưu đãi, chọn loại **Tự động** và đặt thời gian, điều kiện, phạm vi hàng và mức giảm. Chương trình ngắn có thể cấu hình theo khung giờ.
2. Trang chủ hiển thị các chương trình online công khai trong thời gian hiệu lực. Giỏ khi checkout và POS áp dụng chương trình đủ điều kiện theo kênh và chi nhánh.
3. Khi có nhiều ưu đãi hợp lệ, bản hiện tại chọn phương án có số tiền giảm cao nhất. Mã khách nhập được ưu tiên nếu bằng mức giảm. POS yêu cầu bỏ chiết khấu nhập tay khi đang có ưu đãi tự động.
4. Hoàn từng phần dựa trên số tiền thực trả của dòng hàng đã lưu lúc tạo đơn. Chỉnh sửa chương trình về sau không làm đổi số tiền của đơn cũ.

**Nghiệm thu** bằng mã 50.000 đồng cạnh chương trình tự động 70.000 đồng, đổi chi nhánh, tạm dừng chương trình và trả từng phần của cùng đơn. [Bộ tính ưu đãi](../code/server/src/modules/promotions/promotion.service.js) · [Tính tiền hoàn](../code/server/src/modules/orders/orderPricing.js)

## 4. Tích điểm đổi thưởng

1. Super Admin vào **Tích điểm và phần thưởng** tại `/portal/admin/loyalty`, bật chương trình và thiết lập số tiền tương ứng một điểm, giá trị đơn tối thiểu, điểm cần đổi, mệnh giá và hạn sử dụng phần thưởng.
2. Khách mua online bằng tài khoản hoặc mua tại POS gắn với số điện thoại của tài khoản. Điểm được tính trên đơn đã hoàn tất, đã thanh toán và số tiền sau giảm/hoàn. Tỷ lệ được giữ theo lần tích của đơn.
3. Khách mở **Điểm và phần thưởng** tại `/account/loyalty` để xem số dư, lịch sử, đổi điểm lấy mã cá nhân và dán mã vào checkout online. Một mã gắn đúng tài khoản và dùng một lần.
4. Hoàn một phần hoặc toàn bộ tự điều chỉnh điểm. Khi điểm đã được tiêu trước lúc hoàn, số dư có thể âm và chặn đổi thêm cho đến khi được bù bằng điểm mới.

**Nghiệm thu** bằng đơn POS đã gắn khách, đơn online hoàn một phần, hai yêu cầu đổi điểm cùng lúc và dùng mã từ một tài khoản khác. [Kiểm thử ví điểm](../code/server/tests/integration/loyalty.test.js) · [Checkout bằng mã đổi điểm](../code/server/tests/integration/loyalty-checkout.test.js)

## 5. Nhật ký nghiệp vụ và dòng tiền

- **Quản lý chi nhánh** vào `/portal/cashflow` để lọc theo ngày, nguồn và mã chứng từ của chi nhánh mình. **Super Admin** xem từng chi nhánh hoặc toàn chuỗi, và mở `/portal/admin/audit-logs` để kiểm tra người thao tác, loại sự kiện, đối tượng và thay đổi nghiệp vụ.
- Màn hình đối chiếu thanh toán, hoàn tiền, phiếu thu/chi POS, nộp két, COD, thanh toán nhà cung cấp, chi phí đã duyệt và tất toán liên chi nhánh. Chi phí đã duyệt được trình bày riêng với khoản tiền đã chi. Nộp két, nộp COD và bù trừ có hai vế chuyển nội bộ để tránh cộng thành doanh thu hoặc chi phí mới.
- Tổng hợp dựa trên chứng từ vận hành. Dòng của đơn cũ thiếu bản ghi thu tiền riêng được đánh dấu là suy từ dữ liệu cũ. Nhật ký kỹ thuật ghi thao tác cập nhật qua API, còn các sự kiện nghiệp vụ quan trọng cung cấp chi tiết riêng. Nhật ký tránh lưu payload xác thực và dữ liệu thẻ.
- Thử đối soát COD, hủy đơn đã trả trước, tình huống xác nhận hoàn trùng và bù trừ giữa hai chi nhánh. Kiểm tra tổng bên ngoài, chuyển nội bộ và tiền thực đếm cuối ca. [Kiểm thử dòng tiền](../code/server/tests/integration/cashflow.test.js) · [API dòng tiền](../code/server/src/modules/accounting/cashflow.routes.js)

## Phạm vi trước khi chạy thật

Shipper hiện là người giao nội bộ. Tích hợp GHN, đồng bộ sao kê ngân hàng, hoàn tiền tự động qua cổng thanh toán và xử lý hàng hoàn hư hỏng cần vận hành hoặc tích hợp riêng. Mã đổi điểm dùng online. Miễn phí giao có điều kiện, cộng dồn ưu đãi và quà vật lý cần bổ sung khi có chính sách giá vận chuyển và ưu đãi tương ứng. Màn hình dòng tiền là bảng đối chiếu từ chứng từ hiện có. Dữ liệu cũ, sổ kế toán mở kỳ và độ bền của toàn bộ nhật ký khi cơ sở dữ liệu gián đoạn cần được nghiệm thu trước khi dùng làm số liệu kế toán chính thức.
