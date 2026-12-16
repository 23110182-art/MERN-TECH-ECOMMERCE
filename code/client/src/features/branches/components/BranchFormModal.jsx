import { useState, useEffect } from 'react';
import { X, Store, Navigation, Check, QrCode, TrendingUp, MapPin, Loader2 } from 'lucide-react';
import { branchService } from '../services/branchService.js';

const VIETQR_BANK_PRESETS = [
  { bin: '970422', name: 'MB Bank (MB)' },
  { bin: '970436', name: 'Vietcombank (VCB)' },
  { bin: '970407', name: 'Techcombank (TCB)' },
  { bin: '970415', name: 'VietinBank (CTG)' },
  { bin: '970418', name: 'BIDV' },
  { bin: '970416', name: 'ACB' },
  { bin: '970432', name: 'VPBank' },
  { bin: '970423', name: 'TPBank' }
];

const REGION_OPTIONS = [
  { value: 'HCM', label: 'TP. Hồ Chí Minh' },
  { value: 'HANOI', label: 'Hà Nội' },
  { value: 'MIEN_NAM', label: 'Miền Nam' },
  { value: 'MIEN_TRUNG', label: 'Miền Trung' },
  { value: 'MIEN_BAC', label: 'Miền Bắc' },
  { value: 'KHAC', label: 'Khu vực khác' }
];

export const BranchFormModal = ({
  isOpen,
  onClose,
  branch,
  branches = [],
  onSaveBranch
}) => {
  const [name, setName] = useState(() => branch?.name || '');
  const [branchCode, setBranchCode] = useState(() => branch?.branchCode || branch?.code || '');
  const [address, setAddress] = useState(() => branch?.address || '');
  const [phone, setPhone] = useState(() => branch?.phone || (branch ? '' : '02838226868'));
  const [longitude, setLongitude] = useState(
    () => branch?.location?.coordinates?.[0]?.toString() ?? '106.6917'
  );
  const [latitude, setLatitude] = useState(
    () => branch?.location?.coordinates?.[1]?.toString() ?? '10.7725'
  );
  const [region, setRegion] = useState(() => branch?.region || (branch ? 'KHAC' : 'HCM'));
  const [monthlyRevenueTarget, setMonthlyRevenueTarget] = useState(() =>
    String(branch ? (branch.monthlyRevenueTarget ?? 0) : 500000000)
  );
  const [isHeadquarter, setIsHeadquarter] = useState(() =>
    Boolean(branch?.isHeadquarter || branch?.branchCode === 'BR-HQ')
  );
  const [isWarehouse, setIsWarehouse] = useState(() =>
    Boolean(branch?.isWarehouse || branch?.isHeadquarter || branch?.branchCode === 'BR-HQ')
  );
  const [bootstrapInventory, setBootstrapInventory] = useState(() => !branch);
  const [bootstrapFromBranchId, setBootstrapFromBranchId] = useState('');
  const [isActive, setIsActive] = useState(() => branch?.isActive !== false);
  const [bankBin, setBankBin] = useState(() => branch?.bankInfo?.bankBin || '');
  const [bankName, setBankName] = useState(() => branch?.bankInfo?.bankName || '');
  const [accountNumber, setAccountNumber] = useState(() => branch?.bankInfo?.accountNumber || '');
  const [accountName, setAccountName] = useState(() => branch?.bankInfo?.accountName || '');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [benchmark, setBenchmark] = useState(null);
  const [benchmarkLoading, setBenchmarkLoading] = useState(() => Boolean(isOpen && branch?._id));
  const [geocoding, setGeocoding] = useState(false);
  const [mapsUrlInput, setMapsUrlInput] = useState('');

  useEffect(() => {
    let ignore = false;
    if (!isOpen || !branch?._id) return undefined;
    branchService
      .getBranchRevenueBenchmark(branch._id)
      .then((res) => {
        if (!ignore) setBenchmark(res);
      })
      .catch(() => {
        if (!ignore) setBenchmark(null);
      })
      .finally(() => {
        if (!ignore) setBenchmarkLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [isOpen, branch?._id]);

  const handleGeocodeAddress = async () => {
    if (!address.trim()) {
      setErrorMsg('Vui lòng nhập địa chỉ chi nhánh trước khi tự động lấy tọa độ.');
      return;
    }
    setErrorMsg('');
    setGeocoding(true);
    try {
      const q = encodeURIComponent(address.trim());
      const resp = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${q}`);
      const data = await resp.json();
      if (Array.isArray(data) && data.length > 0) {
        setLatitude(String(Number(data[0].lat).toFixed(6)));
        setLongitude(String(Number(data[0].lon).toFixed(6)));
      } else {
        setErrorMsg('Không tìm thấy tọa độ tự động cho địa chỉ này. Hãy thử dán link Google Maps.');
      }
    } catch {
      setErrorMsg('Không thể kết nối dịch vụ định vị. Bạn có thể dán link Google Maps để tách tọa độ.');
    } finally {
      setGeocoding(false);
    }
  };

  const handleParseMapsUrl = (rawUrl) => {
    setMapsUrlInput(rawUrl);
    if (!rawUrl) return;
    const atMatch = rawUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const qMatch = rawUrl.match(/[?&](?:q|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/);
    const embedMatch = rawUrl.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    const found = atMatch || qMatch || embedMatch;
    if (found) {
      setLatitude(String(Number(found[1]).toFixed(6)));
      setLongitude(String(Number(found[2]).toFixed(6)));
      setErrorMsg('');
    }
  };

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    const lngNum = parseFloat(longitude);
    const latNum = parseFloat(latitude);
    if (
      Number.isNaN(lngNum) ||
      Number.isNaN(latNum) ||
      lngNum < -180 ||
      lngNum > 180 ||
      latNum < -90 ||
      latNum > 90
    ) {
      setErrorMsg('Tọa độ GPS không hợp lệ (Kinh độ: -180..180, Vĩ độ: -90..90).');
      return;
    }

    const payload = {
      branchCode: branchCode.trim().toUpperCase(),
      name: name.trim(),
      address: address.trim(),
      phone: phone.trim(),
      location: {
        type: 'Point',
        coordinates: [lngNum, latNum]
      },
      region,
      monthlyRevenueTarget: Math.max(0, Number(monthlyRevenueTarget || 0)),
      isHeadquarter,
      isWarehouse: Boolean(isWarehouse || isHeadquarter),
      isActive,
      bankInfo: {
        bankBin: bankBin.trim(),
        bankName: bankName.trim(),
        accountNumber: accountNumber.trim(),
        accountName: accountName.trim().toUpperCase()
      },
      ...(!branch
        ? {
            bootstrapInventory: Boolean(bootstrapInventory),
            ...(bootstrapFromBranchId ? { bootstrapFromBranchId } : {})
          }
        : {})
    };

    setSaving(true);
    try {
      await onSaveBranch(payload);
      onClose();
    } catch (err) {
      setErrorMsg(
        err.response?.data?.errors?.[0]?.message ||
          err.response?.data?.message ||
          err.message ||
          'Lỗi khi lưu thông tin chi nhánh'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in"
    >
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg max-h-[90vh] shadow-2xl overflow-hidden flex flex-col text-slate-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center">
              <Store className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-sm text-slate-100">
              {branch ? 'Cập nhật thông tin chi nhánh' : 'Thêm mới chi nhánh bán lẻ'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 overflow-y-auto flex-1">
          {errorMsg && (
            <div className="p-2.5 bg-rose-950/80 border border-rose-500/40 rounded-xl text-rose-300 text-xs">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Tên chi nhánh:
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Chi nhánh Quận 3 - TechOne"
                className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Mã định danh (branchCode):
              </label>
              <input
                type="text"
                required
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                placeholder="BR-Q3"
                className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs font-mono font-bold text-cyan-400 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-slate-300 block mb-1">
              Địa chỉ chi nhánh:
            </label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="138 Trần Quang Khải, P. Tân Định, Quận 1, TP.HCM"
              className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Số điện thoại liên hệ:
              </label>
              <input
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="02838226868 hoặc 0909123456"
                className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs font-mono text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Khu vực quản lý (Region):
              </label>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-blue-500"
              >
                {REGION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-300 block">
              Chỉ tiêu doanh thu tháng (Monthly Target - VND):
            </label>
            <input
              type="number"
              min="0"
              step="1000000"
              value={monthlyRevenueTarget}
              onChange={(e) => setMonthlyRevenueTarget(e.target.value)}
              placeholder="500000000"
              className="w-full px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs font-mono text-emerald-400 focus:outline-none focus:border-blue-500"
            />
            {branch?._id && (
              <div className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800 text-[11px] space-y-1.5">
                <div className="flex items-center justify-between text-slate-400">
                  <span className="flex items-center gap-1 font-semibold text-blue-300">
                    <TrendingUp className="w-3.5 h-3.5" />
                    Cơ sở doanh thu thực tế:
                  </span>
                  {benchmarkLoading && <span className="text-[10px] text-slate-500">Đang tính...</span>}
                </div>
                {benchmark && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      <span>
                        Tháng này: <strong className="text-emerald-400">{benchmark.currentMonthRevenue.toLocaleString('vi-VN')}đ</strong>
                      </span>
                      <span>
                        Tháng trước: <strong className="text-slate-100">{benchmark.lastMonthRevenue.toLocaleString('vi-VN')}đ</strong>
                      </span>
                      <span>
                        TB 3 tháng: <strong className="text-slate-100">{benchmark.avg3MonthsRevenue.toLocaleString('vi-VN')}đ</strong>
                      </span>
                    </div>
                    {benchmark.suggestedTarget10Pct > 0 && (
                      <button
                        type="button"
                        onClick={() => setMonthlyRevenueTarget(String(benchmark.suggestedTarget10Pct))}
                        className="px-2 py-0.5 rounded bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 font-bold cursor-pointer"
                      >
                        Gợi ý +10%: {benchmark.suggestedTarget10Pct.toLocaleString('vi-VN')}đ
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* GPS Coordinates GeoJSON */}
          <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-cyan-400 flex items-center gap-1">
                <Navigation className="w-3.5 h-3.5" />
                Tọa độ địa lý GPS (GeoJSON 2dsphere):
              </span>
              <button
                type="button"
                onClick={handleGeocodeAddress}
                disabled={geocoding}
                className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                {geocoding ? <Loader2 className="w-3 h-3 animate-spin" /> : <MapPin className="w-3 h-3" />}
                <span>{geocoding ? 'Đang định vị...' : 'Lấy tọa độ từ địa chỉ'}</span>
              </button>
            </div>
            <input
              type="text"
              value={mapsUrlInput}
              onChange={(e) => handleParseMapsUrl(e.target.value)}
              placeholder="Hoặc dán link Google Maps (VD: https://maps.google.com/.../@10.7725,106.6917,17z)"
              className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700/80 rounded text-[11px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] text-slate-400 block mb-0.5">
                  Kinh độ (Longitude):
                </label>
                <input
                  type="text"
                  required
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  placeholder="106.6917"
                  className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-0.5">
                  Vĩ độ (Latitude):
                </label>
                <input
                  type="text"
                  required
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  placeholder="10.7725"
                  className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>
          </div>

          {/* VietQR Bank Config (SUPER_ADMIN Only) */}
          <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
            <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1">
              <QrCode className="w-3.5 h-3.5" />
              Tài khoản Ngân hàng nhận VietQR tại quầy (tùy chọn):
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] text-slate-400 block mb-0.5">Ngân hàng:</label>
                <select
                  value={bankBin}
                  onChange={(e) => {
                    const bin = e.target.value;
                    setBankBin(bin);
                    const preset = VIETQR_BANK_PRESETS.find((b) => b.bin === bin);
                    if (preset) setBankName(preset.name);
                  }}
                  className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
                >
                  <option value="">-- Mặc định TechOne (MB Bank) --</option>
                  {VIETQR_BANK_PRESETS.map((b) => (
                    <option key={b.bin} value={b.bin}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-0.5">Số tài khoản:</label>
                <input
                  type="text"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder="0901234567"
                  className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-0.5">Tên chủ tài khoản (không dấu):</label>
              <input
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value.toUpperCase())}
                placeholder="CONG TY CO PHAN TECHONE"
                className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="branch-hq"
                checked={isHeadquarter}
                onChange={(e) => setIsHeadquarter(e.target.checked)}
                className="rounded border-slate-700 text-cyan-600 focus:ring-0"
              />
              <label htmlFor="branch-hq" className="text-xs text-cyan-300 cursor-pointer font-semibold">
                Là Kho Trung Tâm Trụ Sở Chính (HQ Warehouse)
              </label>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="branch-warehouse"
                checked={isWarehouse}
                onChange={(e) => setIsWarehouse(e.target.checked)}
                className="rounded border-slate-700 text-cyan-600 focus:ring-0"
              />
              <label htmlFor="branch-warehouse" className="text-xs text-slate-300 cursor-pointer">
                Là Kho trung chuyển vùng (Warehouse Hub)
              </label>
            </div>

            {!branch && (
              <div className="p-2.5 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="branch-bootstrap"
                    checked={bootstrapInventory}
                    onChange={(e) => setBootstrapInventory(e.target.checked)}
                    className="rounded border-slate-700 text-emerald-600 focus:ring-0"
                  />
                  <label htmlFor="branch-bootstrap" className="text-xs text-emerald-300 cursor-pointer font-semibold">
                    Tự động khởi tạo danh mục tồn kho chuẩn (Auto-Bootstrap)
                  </label>
                </div>
                {bootstrapInventory && branches.length > 0 && (
                  <select
                    value={bootstrapFromBranchId}
                    onChange={(e) => setBootstrapFromBranchId(e.target.value)}
                    className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded text-[11px] text-slate-200 focus:outline-none focus:border-blue-500"
                  >
                    <option value="">-- Khởi tạo toàn bộ SKU đang kinh doanh (Min/Max = 0) --</option>
                    {branches.map((b) => (
                      <option key={b._id} value={b._id}>
                        Sao chép định mức từ: {b.name} ({b.branchCode})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="branch-active"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-700 text-blue-600 focus:ring-0"
              />
              <label htmlFor="branch-active" className="text-xs text-slate-300 cursor-pointer">
                Chi nhánh đang hoạt động mở cửa đón khách
              </label>
            </div>
          </div>

          {/* Footer */}
          <div className="pt-3 border-t border-slate-800 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 shadow-md shadow-blue-600/20 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Đang lưu...' : 'Lưu chi nhánh'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default BranchFormModal;
