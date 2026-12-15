# Kế hoạch phát triển nghiệp vụ TechOne

Phạm vi gồm shipper, mã giảm giá, chương trình giảm giá, tích điểm đổi thưởng và nhật ký nghiệp vụ phục vụ quản lý dòng tiền. Kế hoạch dựa trên nhánh `develop` tại `9454ac2`. Ước lượng tham khảo là **8 tuần cho một người phát triển**, có sử dụng dữ liệu kiểm thử và chạy thử tại hai chi nhánh. Tỷ lệ điểm, ngưỡng duyệt, ngân sách khuyến mãi và quy trình nộp COD là các chính sách có thể cấu hình sau khi chốt với nhóm.

## 1. Phần dùng chung và thứ tự triển khai

| Thời gian | Bàn giao | Điều kiện để sang bước tiếp theo |
| --- | --- | --- |
| Tuần 1 | Chuẩn hóa trạng thái đơn, thanh toán, luồng giữ/trả kho và sự kiện tài chính. Lập danh mục lỗi và bổ sung test cho các luồng chịu ảnh hưởng. | Đặt online và POS cùng giữ đúng tồn. Hủy, bàn giao, hoàn tiền và nhận lặp kết quả thanh toán có hành vi nhất quán. |
| Tuần 2–3 | Shipper nội bộ trên giao diện điện thoại, phân công tại portal, luồng giao thất bại/hoàn hàng, bảng nộp và đối soát COD. Ghi nhật ký ngay từ luồng đầu tiên. | Chạy thử đơn trả trước, đơn COD thành công và đơn COD hoàn về; truy được đơn, vận đơn, người giao và chứng từ tiền. |
| Tuần 4–5 | Bộ tính giá dùng chung cho giỏ, checkout và POS. Quản trị mã giảm giá, chiến dịch tự áp dụng và báo cáo sử dụng. | Tổng tiền thống nhất giữa báo giá, đơn, thanh toán, in phiếu và trả một phần. Hai đơn tranh lượt cuối chỉ một đơn giữ được. |
| Tuần 6 | Tích điểm cho đơn đủ điều kiện, lịch sử điểm, đổi thưởng ở tài khoản và áp dụng ưu đãi ở checkout/POS. | Hoàn một phần đảo đúng phần điểm. Hai giao dịch đổi điểm đồng thời giữ số dư chính xác. |
| Tuần 7–8 | Hoàn thiện sổ thu chi, đối soát nguồn tiền và dashboard chi nhánh. Chạy thử đầu cuối và xử lý sai lệch. | Quản lý chi nhánh truy từ số dư hoặc chênh lệch đến từng chứng từ. Gửi lại callback nhiều lần vẫn cho cùng kết quả. |

Dùng lại `Order`, `BranchInventory`, `Serial`, `PosShift`, `InterBranchSettlement` và `AuditLog`. Giữ riêng trạng thái **đơn**, **vận chuyển**, **thanh toán** và **đối soát**. Ví dụ, đơn COD giao thành công có thể đã thu tiền từ khách nhưng vẫn chờ shipper nộp. Một đơn có thể có nhiều lần giao. Mọi thay đổi nối chứng từ với mã đơn và chi nhánh xử lý. [API đơn](../code/server/src/modules/orders/order.routes.js) · [Ca POS](../code/server/src/modules/shifts/posShift.routes.js) · [Mô hình đối soát](../code/server/src/modules/accounting/interBranchSettlement.model.js)

## 2. Phạm vi từng phân hệ

### Shipper và COD

- **Điều phối viên chi nhánh** xem đơn giao tận nơi đã đóng gói, giao việc, đổi người giao có lưu lý do và in phiếu bàn giao. **Shipper** xem các việc được giao trên điện thoại, nhận việc, cập nhật lấy hàng, giao thành công hoặc nhập lý do thất bại. **Khách** xem thời điểm và trạng thái từ trang tra cứu đơn hiện có.
- Thêm thực thể vận đơn, lần giao và chứng từ thu/nộp COD. Với đơn trả trước, số COD bằng 0. Với đơn COD, lưu tiền phải thu, tiền đã thu, tiền đã nộp và chênh lệch. Kế toán hoặc quản lý xác nhận nộp qua chứng từ. Khi hoàn hàng, nhân viên kho xác nhận hàng và Serial thực nhận rồi xử lý nhập lại tồn hoặc chuyển hàng lỗi. Giới hạn thông tin cá nhân hiển thị cho shipper theo việc được giao.
- Làm luồng shipper nội bộ trước để demo và chạy thử độc lập. Sau đó tích hợp GHN qua lớp kết nối riêng để tạo vận đơn, nhận trạng thái và đối chiếu COD. Lưu mã sự kiện của nhà vận chuyển, xử lý gửi lặp một lần và áp dụng quy tắc chuyển trạng thái khi sự kiện đến trễ. [Tài liệu callback GHN](https://api.ghn.vn/home/docs/detail?id=84) · [Shopify về xử lý webhook lặp](https://shopify.dev/docs/apps/build/webhooks/verify-deliveries)

### Mã giảm giá và chương trình khuyến mãi

- Tạo một bộ tính giá ở backend. Bộ tính dùng giá bán hiện hành của SKU, áp dụng ưu đãi theo dòng hàng, theo đơn và cuối cùng theo phí giao. Dùng cùng logic ở xem trước giỏ, tạo đơn, POS và hoàn tiền. Lưu vào đơn số tiền đã giảm theo từng dòng, mã/quy tắc đã dùng, phiên bản chính sách và chi nhánh chịu chi phí ưu đãi.
- **Mã giảm giá.** HQ tạo, lên lịch, tạm dừng và tra lịch sử dùng mã. Hỗ trợ số tiền cố định, phần trăm có trần và miễn/giảm phí giao khi đã có giá vận chuyển. Cấu hình theo SKU/danh mục, đơn tối thiểu, kênh, chi nhánh, hạn dùng và lượt dùng toàn chương trình/theo khách. Giữ lượt dùng khi tạo đơn, xác nhận theo phương thức thanh toán và nhả khi hết hạn/hủy đủ điều kiện. Checkout báo rõ lý do mã không áp dụng.
- **Chương trình tự động.** HQ có các trạng thái nháp, lên lịch, đang chạy, tạm dừng, kết thúc. Bản đầu hỗ trợ giảm theo SKU/danh mục và theo ngưỡng đơn. Flash Sale dùng cùng quy tắc với khung giờ và hạn mức. Giờ áp dụng hiển thị theo `Asia/Ho_Chi_Minh`. Quy tắc mặc định đề xuất là chọn ưu đãi tốt nhất trong nhóm loại trừ, chỉ cộng dồn khi chương trình cho phép. Combo, quà tặng và lập ngân sách nâng cao triển khai sau khi bộ tính giá ổn định. [CellphoneS về áp mã khi checkout](https://cellphones.com.vn/huong-dan-mua-hang-online) · [Shopify về hạn mức và giữ lượt](https://help.shopify.com/en/manual/discounts/discounts-faq) · [Shopify về cộng dồn](https://help.shopify.com/en/manual/discounts/discount-combinations)

### Tích điểm đổi thưởng

- Mỗi tài khoản khách có lịch sử giao dịch điểm dùng chung cho online và POS. Hiển thị điểm chờ, điểm có thể dùng, điểm sắp hết hạn và lý do mỗi giao dịch. POS xác nhận đúng khách sở hữu tài khoản trước khi đổi điểm.
- Tính điểm từ giá trị hàng đủ điều kiện sau giảm và sau hoàn, căn cứ vào giá trị đã lưu trên đơn. Điểm chuyển sang khả dụng khi đơn đã thanh toán và hoàn tất theo chính sách đổi trả. Hoàn hoặc hủy đơn tạo bút toán đảo điểm. Khi điểm đã được dùng trước lúc hoàn hàng, áp dụng quy tắc xử lý đã công bố cho khách và lưu lý do.
- Bản đầu cho đổi điểm lấy phiếu mua hàng dùng một lần để tái sử dụng module mã giảm giá. Dùng giao dịch có khóa chống ghi trùng cho tích, đổi, trả điểm và hết hạn. HQ cấu hình tỷ lệ, trần và danh mục phần thưởng. [Quà Tặng VIP của Thế Giới Di Động](https://www.thegioididong.com/hoi-dap/huong-dan-cach-tich-su-dung-diem-tren-ung-dung-qua-tang-vip-1422694)

### Nhật ký nghiệp vụ và sổ dòng tiền

- **Nhật ký nghiệp vụ** lưu người thực hiện, quyền, chi nhánh liên quan, thời gian, chứng từ, lý do và thay đổi trước/sau. Lập danh mục sự kiện bao phủ bán hàng, hủy/trả, thanh toán, bàn giao giao vận, COD, chi phí, nộp két, tất toán, thay đổi giá, mã giảm giá, điểm và quyền. Mỗi sự kiện quan trọng có test chứng minh được ghi. Chỉ lưu dữ liệu cần thiết để truy vết, lọc thông tin xác thực và dữ liệu nhạy cảm.
- **Sổ dòng tiền** ghi số tiền, chiều thu/chi, nguồn tiền, thời điểm nghiệp vụ, chi nhánh giữ tiền, chi nhánh ghi nhận doanh thu, mã chứng từ và trạng thái đối soát. Theo dõi riêng tiền két, tiền đang chờ shipper nộp, tiền chờ cổng thanh toán và bù trừ giữa các chi nhánh. Tiền chuyển nội bộ phải có hai vế cùng tham chiếu để tổng toàn chuỗi triệt tiêu. Sửa sai bằng bút toán đảo hoặc điều chỉnh có phê duyệt.
- Với nghiệp vụ tiền, ghi nghiệp vụ và sự kiện cần lưu trong cùng giao dịch MongoDB hoặc ghi sự kiện chờ xử lý trong cùng giao dịch rồi chạy cơ chế thử lại có khóa chống trùng. Áp dụng trên replica set, cập nhật môi trường test và kiểm tra lỗi giữa chừng. Chỉ chuyển nguồn báo cáo sang sổ mới sau khi khớp số liệu quỹ, thanh toán, đối soát và hoàn tiền trên dữ liệu chạy thử. Ghi số dư mở kỳ có phê duyệt cho dữ liệu lịch sử thiếu chứng từ. [Audit Log hiện có](../code/server/src/modules/audit/auditLog.service.js) · [Báo cáo tài chính HQ](../code/server/src/modules/finance/hqFinance.service.js)

## 3. Sửa hệ thống hiện tại song song

| Việc | Trạng thái và tiêu chí |
| --- | --- |
| Đóng gói nhảy sai trạng thái | **Đã sửa.** API đóng gói chỉ đưa đơn tới sẵn sàng nhận hoặc sẵn sàng giao đúng phương thức. Thử trạng thái sai phải giữ nguyên Serial. [Xử lý đóng gói](../code/server/src/modules/orders/order.service.js) |
| Tất toán liên chi nhánh thiếu nhật ký, dễ bị ghi đè khi xác nhận đồng thời | **Đã sửa.** Đổi trạng thái có điều kiện, chỉ một yêu cầu thành công, ghi mã chứng từ, số tiền, các chi nhánh và người xác nhận. Portal có bộ lọc sự kiện. Ghi nhật ký hiện vẫn theo cơ chế ghi riêng của hệ thống; bảo đảm nhất quán khi lưu log thất bại thuộc bước sổ dòng tiền. [Tất toán](../code/server/src/modules/accounting/settlement.service.js) · [Nhật ký portal](../code/client/src/pages/portal/AuditTrailPage.jsx) |
| Màn hình đăng ký giới thiệu tích điểm trước khi có chức năng | **Đã sửa.** Nội dung hiện mô tả theo dõi đơn và bảo hành. [Đăng ký](../code/client/src/features/auth/components/RegisterForm.jsx) |
| VNPay và trạng thái thanh toán | **Tuần 1.** Rà soát xác thực kết quả, kiểm tra số tiền và tham chiếu, bỏ qua bản tin trùng hoặc đến trễ, xử lý đơn hủy/hết hạn và phát sinh thanh toán muộn. Kiểm tra bằng dữ liệu Sandbox. [Xử lý thanh toán](../code/server/src/modules/orders/order.service.js#L1592) |
| Giữ tồn, gán Serial và hoàn kho | **Tuần 1.** Bổ sung kiểm tra lỗi khi tạo đơn sau bước trừ tồn, gán đủ Serial đúng dòng SKU và cạnh tranh online–POS. Nghiệm thu hủy đơn, giao thất bại và hoàn hàng theo tình trạng thiết bị. [Xử lý đơn và tồn](../code/server/src/modules/orders/order.service.js) |
| Tính bù trừ và báo cáo tiền | **Tuần 1 và tuần 7.** Chốt nguồn thực thu theo từng kênh, rà soát giá vốn ước tính 85%, phí 3%, và nguy cơ trùng chi giữa phiếu chi POS và chi phí vận hành đã duyệt. Đối chiếu số dư đầu kỳ, cuối kỳ và chuyển tiền giữa hai chi nhánh. [Công thức bù trừ](../code/server/src/modules/accounting/settlement.service.js) · [P&L](../code/server/src/modules/finance/hqFinance.service.js) |

## 4. Kịch bản chạy thử trước khi mở toàn chuỗi

1. Khách đặt COD tại chi nhánh A, dùng mã, shipper giao và nộp tiền. Quản lý lần từ chứng từ nộp về đơn và vận đơn. Hệ thống chỉ cộng điểm một lần khi đủ điều kiện.
2. Đơn trả trước giao thất bại. Kho nhận lại đúng Serial. Bộ phận phụ trách hoàn tiền và hệ thống ghi bút toán tương ứng. Gửi lại trạng thái cũ hoặc lặp nhận hàng không làm tăng tồn hay hoàn lần hai.
3. Khách mua tại quầy bằng phiếu đổi điểm, sau đó trả một dòng. Tiền hoàn khớp giá trị thực trả của dòng, phần điểm và ưu đãi được xử lý theo chính sách đã lưu trên đơn.
4. Hai chi nhánh có cùng ngày với tiền POS, chuyển khoản, COD chưa nộp, chi phí đã duyệt và bù trừ nội bộ. Kiểm tra số cuối ca, khoản đang đối soát, tổng toàn chuỗi và quyền xem dữ liệu của từng vai trò.
