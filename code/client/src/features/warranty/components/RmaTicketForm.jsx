import { useState, useEffect } from 'react';
import { useSelector } from 'react-redux';
import {
  ClipboardList,
  Calendar,
  ShieldAlert,
  ArrowRight,
  User,
  Phone,
  KeyRound,
  Zap,
  Package,
  FileText
} from 'lucide-react';

const getDefaultReturnDate = () => {
  const d = new Date();
  d.setDate(d.getDate() + 3);
  return d.toISOString().slice(0, 10);
};

export const RmaTicketForm = ({ warrantyData, prefillData = null, onSubmit, isSubmitting = false }) => {
  const authUser = useSelector((state) => state.auth?.user);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [issueDescription, setIssueDescription] = useState('');
  const [appearanceCondition, setAppearanceCondition] = useState('');
  const [devicePassword, setDevicePassword] = useState('');
  const [powerStatus, setPowerStatus] = useState('Hoạt động / Lên nguồn bình thường');
  const [sealStatus, setSealStatus] = useState('Tem nguyên vẹn, không dấu hiệu ẩm/nước');
  const [dataBackupAcknowledged, setDataBackupAcknowledged] = useState(false);
  const [accessoriesText, setAccessoriesText] = useState('Thân thiết bị');
  const [estimatedReturnDate, setEstimatedReturnDate] = useState(getDefaultReturnDate);
  const [notes, setNotes] = useState('');

  const isSmartDevice = !warrantyData
    ? true
    : /laptop|dien-thoai|iphone|android|tablet|macbook|phone/i.test(
        `${warrantyData.categorySlug || ''} ${warrantyData.categoryName || ''} ${warrantyData.productName || ''}`
      );

  useEffect(() => {
    if (warrantyData?.customer || prefillData) {
      setCustomerName(prefillData?.customerName || warrantyData?.customer?.fullName || '');
      setCustomerPhone(prefillData?.customerPhone || warrantyData?.customer?.phone || '');
      setCustomerAddress(warrantyData?.customer?.address || '');
      if (prefillData?.issueDescription) {
        setIssueDescription(prefillData.issueDescription);
      }
    } else {
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
    }
  }, [warrantyData, prefillData]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!warrantyData || !issueDescription.trim()) return;

    // Convert comma-separated or newline-separated accessories into array
    const accessoriesArray = accessoriesText
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    onSubmit({
      serialNumber: warrantyData.serialNumber,
      productName: warrantyData.productName,
      staffName: authUser?.fullName || 'Kỹ thuật viên',
      customerInfo: {
        fullName: customerName.trim() || warrantyData.customer?.fullName || 'Khách hàng',
        phone: customerPhone.trim() || warrantyData.customer?.phone || '',
        address: customerAddress.trim() || warrantyData.customer?.address || ''
      },
      issueDescription: issueDescription.trim(),
      appearanceCondition: appearanceCondition.trim(),
      devicePassword: isSmartDevice ? devicePassword.trim() : '',
      powerStatus,
      sealStatus,
      dataBackupAcknowledged: isSmartDevice ? dataBackupAcknowledged : false,
      accessories: accessoriesArray.length > 0 ? accessoriesArray : ['Thân thiết bị'],
      estimatedReturnDate,
      notes: notes.trim()
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl text-slate-100"
    >
      <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
        <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center">
          <ClipboardList className="w-4 h-4" />
        </div>
        <div>
          <h3 className="font-bold text-sm text-slate-100">
            Biên Bản Tiếp Nhận Thiết Bị Bảo Hành &amp; Sửa Chữa
          </h3>
          <p className="text-xs text-slate-400">
            Thu ngân chỉ kiểm tra &amp; ghi nhận ngoại quan cơ bản tại quầy trước khi chuyển Kỹ thuật / TTBH
          </p>
        </div>
      </div>

      {prefillData?.complaintCode && (
        <div className="p-3 bg-blue-950/40 border border-blue-500/40 rounded-xl text-xs text-blue-200">
          Đang tiếp nhận từ Yêu cầu Online <strong className="font-mono text-cyan-300">{prefillData.complaintCode}</strong> — thông tin khách và lỗi đã được điền sẵn.
        </div>
      )}

      {/* Thông tin khách hàng gửi máy */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-semibold text-slate-300 block mb-1">
            Họ tên khách hàng gửi máy:
          </label>
          <div className="relative">
            <User className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Nhập tên khách hàng..."
              className="w-full pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-300 block mb-1">
            Số điện thoại liên hệ nhận máy:
          </label>
          <div className="relative">
            <Phone className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Ví dụ: 0912345678"
              className="w-full pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Tình trạng hoạt động cơ bản & Tem bảo hành */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-semibold text-slate-300 block mb-1">
            <span className="inline-flex items-center gap-1">
              <Zap className="w-3.5 h-3.5 text-amber-400" /> Tình trạng hoạt động khi nhận:
            </span>
          </label>
          <select
            value={powerStatus}
            onChange={(e) => setPowerStatus(e.target.value)}
            className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="Hoạt động / Lên nguồn bình thường">Hoạt động / Lên nguồn bình thường</option>
            <option value="Chập chờn / Lúc được lúc không">Chập chờn / Lúc được lúc không</option>
            <option value="Mất nguồn / Không lên tín hiệu">Mất nguồn / Không lên tín hiệu</option>
            {isSmartDevice ? (
              <option value="Treo logo / Lỗi hệ điều hành">Treo logo / Lỗi hệ điều hành</option>
            ) : (
              <option value="Lỗi kết nối / Cổng tín hiệu">Lỗi kết nối / Cổng tín hiệu</option>
            )}
          </select>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-300 block mb-1">
            Tình trạng tem bảo hành &amp; Ẩm/Chất lỏng:
          </label>
          <select
            value={sealStatus}
            onChange={(e) => setSealStatus(e.target.value)}
            className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="Tem nguyên vẹn, không dấu hiệu ẩm/nước">Tem nguyên vẹn, không dấu hiệu ẩm/nước</option>
            <option value="Tem bảo hành mờ / trầy nhẹ">Tem bảo hành mờ / trầy nhẹ</option>
            <option value="Có dấu hiệu ẩm / vào chất lỏng">Có dấu hiệu ẩm / vào chất lỏng</option>
            <option value="Bảo hành điện tử (không tem giấy)">Bảo hành điện tử (không tem giấy)</option>
          </select>
        </div>
      </div>

      {/* Mật khẩu & Sao lưu dữ liệu (chỉ hiện cho Smartphone / Laptop / Tablet) */}
      {isSmartDevice && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1">
              <span className="inline-flex items-center gap-1">
                <KeyRound className="w-3.5 h-3.5 text-indigo-400" /> Mật khẩu mở khóa / Tài khoản (PIN, iCloud, BitLocker):
              </span>
            </label>
            <input
              type="text"
              value={devicePassword}
              onChange={(e) => setDevicePassword(e.target.value)}
              placeholder="Mật khẩu hoặc 'Khách đã tắt mật khẩu'..."
              className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <label className="flex items-center gap-2 p-2.5 mt-4 sm:mt-0 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={dataBackupAcknowledged}
              onChange={(e) => setDataBackupAcknowledged(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-blue-500"
            />
            <span>Đã nhắc khách sao lưu dữ liệu cá nhân trước khi gửi máy</span>
          </label>
        </div>
      )}

      {/* Lỗi mô tả từ khách */}
      <div>
        <label className="text-xs font-semibold text-slate-300 block mb-1">
          Hiện trạng lỗi theo mô tả của khách hàng <span className="text-rose-400">*</span>:
        </label>
        <textarea
          rows="2"
          required
          value={issueDescription}
          onChange={(e) => setIssueDescription(e.target.value)}
          placeholder="Mô tả chi tiết lỗi khách phản ánh (ví dụ: máy không nhận sạc, màn hình có sọc, loa rè...)"
          className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500 font-medium"
        />
      </div>

      {/* Tình trạng ngoại quan */}
      <div>
        <label className="text-xs font-semibold text-slate-300 block mb-1">
          Đánh giá ngoại quan thiết bị (Màn hình, thân vỏ, trầy xước, cấn móp, tem seal):
        </label>
        <textarea
          rows="2"
          value={appearanceCondition}
          onChange={(e) => setAppearanceCondition(e.target.value)}
          placeholder="Nhập tự do hiện trạng thực tế (ví dụ: góc phải trầy nhẹ, lưng đẹp, tem ốc chưa có dấu hiệu tháo mở...)"
          className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
        />
      </div>

      {/* Phụ kiện đi kèm */}
      <div>
        <label className="text-xs font-semibold text-slate-300 block mb-1">
          <span className="inline-flex items-center gap-1">
            <Package className="w-3.5 h-3.5 text-blue-400" /> Phụ kiện nhận kèm thiết bị:
          </span>
        </label>
        <input
          type="text"
          value={accessoriesText}
          onChange={(e) => setAccessoriesText(e.target.value)}
          placeholder={
            isSmartDevice
              ? 'Ví dụ: Thân máy, Củ sạc, Cáp sạc, Hộp zin...'
              : 'Ví dụ: Thân thiết bị, Dây nguồn / HDMI, Hộp sạc, Đầu thu USB...'
          }
          className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
        />
      </div>

      {/* Ngày hẹn trả & Ghi chú thêm */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-semibold text-slate-300 block mb-1">
            Ngày hẹn bàn giao dự kiến:
          </label>
          <div className="relative">
            <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="date"
              value={estimatedReturnDate}
              onChange={(e) => setEstimatedReturnDate(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-slate-300 block mb-1">
            <span className="inline-flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-slate-400" /> Ghi chú nội bộ tiếp nhận:
            </span>
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ghi chú kỹ thuật nếu có..."
            className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Cảnh báo nếu thiết bị hết bảo hành */}
      {warrantyData && !warrantyData.isEligible && (
        <div className="p-3 bg-amber-950/40 border border-amber-600/40 rounded-xl flex items-center gap-2 text-xs text-amber-300">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400" />
          <span>
            Máy đã hết bảo hành chính hãng. Sau khi kỹ thuật viên kiểm tra sẽ lập Báo giá chi tiết
            để khách hàng phê duyệt trước khi tiến hành sửa chữa.
          </span>
        </div>
      )}

      {/* Submit Button */}
      <div className="pt-2 border-t border-slate-800 flex justify-end">
        <button
          type="submit"
          disabled={!warrantyData || !issueDescription.trim() || isSubmitting}
          className="w-full sm:w-auto px-6 py-3 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-600 text-white font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 cursor-pointer disabled:cursor-not-allowed"
        >
          {isSubmitting ? (
            <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
          ) : (
            <>
              <span>XUẤT PHIẾU TIẾP NHẬN BẢO HÀNH</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>
    </form>
  );
};

export default RmaTicketForm;
