import { useState, useEffect } from 'react';
import { 
  User, 
  Banknote, 
  QrCode, 
  Landmark,
  Tag, 
  AlertTriangle,
  Search,
  History,
  ShieldCheck,
  ZoomIn,
  X
} from 'lucide-react';
import posService from '../services/posService.js';

const VN_PHONE_REGEX = /^(0|\+84)(3|5|7|8|9)[0-9]{8}$/;

export const PosCheckoutPanel = ({
  customerInfo,
  onUpdateCustomer,
  subtotal = 0,
  discount = 0,
  isDiscountLocked = false,
  tax = 0,
  total = 0,
  prepaidAmount = 0,
  returnCredit = 0,
  tabMode = 'SALE',
  hasReturnSelected = false,
  amountDue = null,
  customerPaid = 0,
  change = 0,
  onUpdateDiscount,
  onUpdateCustomerPaid,
  paymentMethod = 'CASH',
  onSelectPaymentMethod,
  onCheckout,
  isProcessing = false,
  missingSerialCount = 0,
  itemCount = 0,
  branchBankInfo = null,
  currentShift = null,
  onOpenShiftModal,
  customerInputRef,
  discountInputRef,
  promotionField
}) => {
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [isQrZoomed, setIsQrZoomed] = useState(false);
  const [isTypingCash, setIsTypingCash] = useState(false);
  const [phoneInput, setPhoneInput] = useState(customerInfo?.phone || '');
  const [nameInput, setNameInput] = useState(customerInfo?.fullName || '');
  const [addressInput, setAddressInput] = useState(customerInfo?.address || '');
  const [customerError, setCustomerError] = useState('');
  const [crmResult, setCrmResult] = useState(null);
  const [isLookingUpCrm, setIsLookingUpCrm] = useState(false);

  useEffect(() => {
    if (showCustomerModal) {
      setPhoneInput(customerInfo?.phone || '');
      setNameInput(customerInfo?.fullName || '');
      setAddressInput(customerInfo?.address || '');
      setCustomerError('');
      setCrmResult(null);
    }
  }, [showCustomerModal, customerInfo]);

  const handleLookupCustomer = async () => {
    const cleanPhone = phoneInput.trim();
    if (!cleanPhone || !VN_PHONE_REGEX.test(cleanPhone)) {
      setCustomerError('Vui lòng nhập đủ SĐT hợp lệ (10 số) để tra cứu CRM.');
      return;
    }
    setIsLookingUpCrm(true);
    setCustomerError('');
    try {
      const data = await posService.lookupCustomerByPhone(cleanPhone);
      setCrmResult(data);
      if (data?.found && data.customer) {
        if (data.customer.fullName) setNameInput(data.customer.fullName);
        if (data.customer.address) setAddressInput(data.customer.address);
      }
    } catch (err) {
      setCustomerError(err?.response?.data?.message || err?.message || 'Không thể tra cứu thông tin khách hàng.');
    } finally {
      setIsLookingUpCrm(false);
    }
  };

  const formatVnd = (num) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(num || 0);
  const formatGroupedNumber = (num) => (num > 0 ? new Intl.NumberFormat('vi-VN').format(num) : '');
  const formatShortChip = (num) => {
    if (num >= 1000000) {
      const tr = Number((num / 1000000).toFixed(2));
      return `${tr} Tr`;
    }
    if (num >= 1000) return `${Math.round(num / 1000)}k`;
    return `${num}đ`;
  };

  const effectiveAmountDue = amountDue !== null ? amountDue : total - prepaidAmount - returnCredit;
  const duePositive = Math.max(0, Math.round(effectiveAmountDue || 0));

  const typedCashSuggestions = (() => {
    if (!isTypingCash || !customerPaid || customerPaid <= 0) return [];
    const results = [];
    let candidate = customerPaid;
    while (candidate < 100000) {
      candidate *= 10;
    }
    while (candidate <= 500000000 && results.length < 4) {
      if (candidate !== customerPaid) {
        results.push(candidate);
      }
      candidate *= 10;
    }
    return results;
  })();

  const defaultRoundingSuggestions = (() => {
    if (duePositive <= 0) return [0];
    const set = new Set([duePositive]);
    [100000, 500000, 1000000, 5000000].forEach((step) => {
      const rounded = Math.ceil(duePositive / step) * step;
      if (rounded > duePositive) set.add(rounded);
    });
    return Array.from(set).slice(0, 4);
  })();

  const quickMoneyDenominations = typedCashSuggestions.length > 0 ? typedCashSuggestions : defaultRoundingSuggestions;

  const handleSaveCustomer = (e) => {
    e.preventDefault();
    const cleanPhone = phoneInput.trim();
    const cleanName = nameInput.trim();

    if (cleanPhone && !VN_PHONE_REGEX.test(cleanPhone)) {
      setCustomerError('Số điện thoại không đúng định dạng di động Việt Nam (VD: 0912345678).');
      return;
    }

    onUpdateCustomer({
      fullName: cleanName || (cleanPhone ? 'Khách hàng tại quầy' : 'Khách vãng lai'),
      phone: cleanPhone,
      address: addressInput.trim()
    });
    setCustomerError('');
    setShowCustomerModal(false);
  };

  const isInsufficientCash =
    paymentMethod === 'CASH' && effectiveAmountDue > 0 && customerPaid > 0 && customerPaid < effectiveAmountDue;
  const isCheckoutDisabled =
    !currentShift ||
    (tabMode === 'EXCHANGE_RETURN' ? !hasReturnSelected : itemCount === 0) ||
    missingSerialCount > 0 ||
    isProcessing ||
    isInsufficientCash;

  return (
    <div className="w-full md:w-80 xl:w-96 shrink-0 bg-slate-900 border-l border-slate-800 flex flex-col justify-between h-full min-h-0 select-none text-slate-100">
      <div className="p-4 space-y-4 flex-1 min-h-0 overflow-y-auto">
        {/* Customer Header Bar (F4) */}
        <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center">
              <User className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-200">{customerInfo?.fullName || 'Khách vãng lai'}</p>
              <p className="text-[11px] font-mono text-slate-400">{customerInfo?.phone || 'Khách lẻ (Không lưu SĐT)'}</p>
            </div>
          </div>
          <button
            type="button"
            ref={customerInputRef}
            onClick={() => setShowCustomerModal(true)}
            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-md border border-slate-700 transition-colors flex items-center gap-1 cursor-pointer"
          >
            <span>Đổi</span>
            <kbd className="text-[10px] text-blue-400 font-bold bg-slate-900 px-1 py-0.2 rounded border border-slate-700">F4</kbd>
          </button>
        </div>

        {/* Payment Summary Lines */}
        <div className="space-y-2 py-2 border-y border-slate-800 text-xs">
          <div className="flex justify-between text-slate-400">
            <span>Tiền hàng ({itemCount} món)</span>
            <span className="font-mono text-slate-200">{formatVnd(subtotal)}</span>
          </div>

          <div className="flex items-center justify-between text-slate-400">
            <span className="flex items-center gap-1">
              <Tag className="w-3.5 h-3.5 text-blue-400" />
              Chiết khấu / Giảm giá:
            </span>
            <div className="flex items-center gap-1">
              <input
                ref={discountInputRef}
                type="number"
                min="0"
                max={subtotal}
                step="10000"
                disabled={isDiscountLocked}
                value={discount}
                onChange={(e) => {
                  const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                  onUpdateDiscount(subtotal > 0 ? Math.min(subtotal, val) : val);
                }}
                className="w-24 text-right bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-xs text-rose-400 font-mono focus:outline-none focus:border-blue-500 disabled:opacity-60 disabled:cursor-not-allowed"
              />
              <kbd className="text-[9px] text-slate-500 bg-slate-800 px-1 py-0.5 rounded border border-slate-700">F8</kbd>
            </div>
          </div>
          <p className="text-[10px] text-slate-500 text-right -mt-1">
            {isDiscountLocked ? 'Chiết khấu đã khóa theo đơn gốc' : 'Thu ngân giảm tối đa 5% / 500k'}
          </p>

          <div className="flex justify-between text-slate-400">
            <span>Thuế VAT (Đã bao gồm)</span>
            <span className="font-mono text-slate-300">{formatVnd(tax)}</span>
          </div>
          {prepaidAmount > 0 && (
            <div className="flex justify-between text-emerald-400 font-semibold">
              <span>Đã thanh toán Online</span>
              <span className="font-mono">-{formatVnd(prepaidAmount)}</span>
            </div>
          )}
          {returnCredit > 0 && (
            <div className="flex justify-between text-amber-400 font-semibold">
              <span>Giá trị hàng trả lại</span>
              <span className="font-mono">-{formatVnd(returnCredit)}</span>
            </div>
          )}
        </div>

        {/* TỔNG THANH TOÁN (To, Nổi Bật) */}
        <div
          className={`p-3.5 rounded-xl border ${
            effectiveAmountDue < 0
              ? 'bg-amber-950/40 border-amber-700/50'
              : 'bg-blue-950/40 border-blue-800/50'
          }`}
        >
          <div
            className={`text-xs font-semibold uppercase tracking-wider mb-1 ${
              effectiveAmountDue < 0 ? 'text-amber-300' : 'text-blue-300'
            }`}
          >
            {prepaidAmount > 0 || returnCredit > 0
              ? effectiveAmountDue < 0
                ? 'Cần hoàn lại khách:'
                : 'Cần thu thêm tại quầy:'
              : 'Khách phải thanh toán:'}
          </div>
          <div
            className={`text-2xl font-black font-mono tracking-tight ${
              effectiveAmountDue < 0 ? 'text-amber-400' : 'text-blue-400'
            }`}
          >
            {formatVnd(Math.abs(effectiveAmountDue))}
          </div>
          {(prepaidAmount > 0 || returnCredit > 0) && (
            <div className="text-[11px] text-slate-400 mt-1 font-mono">
              Tổng hàng lấy mới: {formatVnd(total)}
            </div>
          )}
        </div>

        {promotionField}

        {/* Payment Method Selector */}
        <div>
          <label className="text-xs font-semibold text-slate-400 block mb-2">
            Phương thức thanh toán:
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => onSelectPaymentMethod('CASH')}
              className={`p-2 rounded-xl border flex flex-col items-center justify-center gap-1 text-[11px] font-bold transition-all cursor-pointer ${
                paymentMethod === 'CASH'
                  ? 'bg-emerald-600/20 border-emerald-500 text-emerald-400 shadow-md shadow-emerald-500/10'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Banknote className="w-4 h-4" />
              <span>Tiền mặt</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectPaymentMethod('BANK_TRANSFER')}
              className={`p-2 rounded-xl border flex flex-col items-center justify-center gap-1 text-[11px] font-bold transition-all cursor-pointer ${
                paymentMethod === 'BANK_TRANSFER'
                  ? 'bg-cyan-600/20 border-cyan-500 text-cyan-300 shadow-md shadow-cyan-500/10'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Landmark className="w-4 h-4" />
              <span>VietQR / CK</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectPaymentMethod('VNPAY')}
              className={`p-2 rounded-xl border flex flex-col items-center justify-center gap-1 text-[11px] font-bold transition-all cursor-pointer ${
                paymentMethod === 'VNPAY'
                  ? 'bg-blue-600/20 border-blue-500 text-blue-400 shadow-md shadow-blue-500/10'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <QrCode className="w-4 h-4" />
              <span>VNPAY QR</span>
            </button>
          </div>
        </div>

        {/* Conditional Payment Method Details */}
        {paymentMethod === 'CASH' ? (
          <div className="space-y-2.5 bg-slate-950 p-3 rounded-xl border border-slate-800">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-300 shrink-0">Khách đưa:</span>
              <div className="relative flex items-center w-40">
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="0"
                  value={formatGroupedNumber(customerPaid)}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '');
                    const parsed = digits ? Math.min(999999999, parseInt(digits, 10)) : 0;
                    setIsTypingCash(parsed > 0);
                    onUpdateCustomerPaid(parsed);
                  }}
                  className="w-full text-right bg-slate-900 border border-slate-700 rounded-lg pl-2 pr-10 py-1.5 text-sm font-mono font-bold text-emerald-400 focus:outline-none focus:border-emerald-500"
                />
                <span className="absolute right-6 text-[11px] font-semibold text-slate-500 pointer-events-none">đ</span>
                {customerPaid > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsTypingCash(false);
                      onUpdateCustomerPaid(0);
                    }}
                    title="Xóa số tiền"
                    className="absolute right-1.5 p-0.5 rounded text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Quick cash buttons (Ngân hàng / Làm tròn thông minh) */}
            <div className="space-y-1">
              {typedCashSuggestions.length > 0 && (
                <div className="text-[10px] text-slate-500 flex items-center justify-between">
                  <span>Gợi ý nhanh theo số đang nhập:</span>
                  <button
                    type="button"
                    onClick={() => setIsTypingCash(false)}
                    className="text-slate-400 hover:text-slate-200 underline cursor-pointer"
                  >
                    Gợi ý theo đơn
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                {quickMoneyDenominations.map((denom, idx) => {
                  const isExact = typedCashSuggestions.length === 0 && denom === duePositive;
                  const isEnough = duePositive > 0 && denom >= duePositive;
                  const label = isExact ? (duePositive > 0 ? `Vừa đủ (${formatShortChip(denom)})` : 'Vừa đủ (0đ)') : formatShortChip(denom);
                  return (
                    <button
                      key={`${denom}-${idx}`}
                      type="button"
                      onClick={() => {
                        setIsTypingCash(false);
                        onUpdateCustomerPaid(denom);
                      }}
                      className={`px-2 py-1 rounded-lg border text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                        isExact
                          ? 'bg-blue-600/20 border-blue-500/50 text-blue-300 hover:bg-blue-600/30'
                          : isEnough && typedCashSuggestions.length > 0
                            ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20'
                            : 'bg-slate-900 hover:bg-slate-800 border-slate-700/70 text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tiền thừa trả khách */}
            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs font-semibold">
              <span className="text-slate-400">Tiền thối lại:</span>
              <span className={`font-mono text-sm font-bold ${change >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {change >= 0 ? formatVnd(change) : `Thiếu ${formatVnd(Math.abs(change))}`}
              </span>
            </div>
            {isInsufficientCash && (
              <p className="text-[11px] text-rose-400 font-medium">
                ⚠️ Số tiền khách đưa chưa đủ để thanh toán đơn hàng.
              </p>
            )}
          </div>
        ) : paymentMethod === 'BANK_TRANSFER' ? (
          (() => {
            const hasCustomBank = Boolean(branchBankInfo?.bankBin && branchBankInfo?.accountNumber);
            const bankBin = hasCustomBank ? branchBankInfo.bankBin : '970422';
            const bankName = hasCustomBank ? (branchBankInfo.bankName || 'Ngân hàng Chi nhánh') : 'MB Bank (TechOne HQ)';
            const accountNumber = hasCustomBank ? branchBankInfo.accountNumber : '0901234567';
            const accountName = hasCustomBank ? (branchBankInfo.accountName || 'TECHONE') : 'CONG TY CO PHAN TECHONE';
            const transferNote = `TECHONE POS ${customerInfo?.phone || 'KHACH LE'}`;
            const qrAmount = Math.max(0, Math.round(effectiveAmountDue || 0));
            const vietQrUrl = `https://img.vietqr.io/image/${encodeURIComponent(bankBin)}-${encodeURIComponent(accountNumber)}-compact2.png?amount=${qrAmount}&addInfo=${encodeURIComponent(transferNote)}&accountName=${encodeURIComponent(accountName)}`;

            return (
              <div className="bg-slate-950 p-3 rounded-xl border border-cyan-500/30 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setIsQrZoomed(true)}
                  title="Bấm để phóng to mã VietQR"
                  className="group relative w-40 h-40 mx-auto bg-white p-1.5 rounded-xl flex items-center justify-center shadow-md overflow-hidden cursor-pointer ring-2 ring-transparent hover:ring-cyan-400 transition-all"
                >
                  <img
                    src={vietQrUrl}
                    alt="Mã VietQR chuyển khoản"
                    className="w-full h-full object-contain"
                  />
                  <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-slate-900/85 text-cyan-300 text-[10px] font-bold inline-flex items-center gap-1 opacity-90 group-hover:opacity-100">
                    <ZoomIn className="w-3 h-3" />
                    <span>Phóng to</span>
                  </span>
                </button>
                <div className="text-[11px] space-y-1 bg-slate-900/90 border border-slate-800 rounded-lg p-2.5">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Ngân hàng:</span>
                    <span className="font-bold text-cyan-300 text-right">{bankName}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Số TK:</span>
                    <span className="font-mono font-bold text-white">{accountNumber}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Chủ TK:</span>
                    <span className="font-semibold text-slate-200 text-right">{accountName}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Số tiền:</span>
                    <span className="font-mono font-bold text-emerald-400">{formatVnd(qrAmount)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Nội dung:</span>
                    <span className="font-mono text-amber-300 text-right">{transferNote}</span>
                  </div>
                </div>
                <p className="text-[10px] text-center text-slate-400">
                  Bấm vào mã QR để phóng to cho khách dễ quét, kiểm tra tiền vào rồi bấm Thanh toán [F9].
                </p>

                {/* Modal Phóng to Mã VietQR */}
                {isQrZoomed && (
                  <div
                    onClick={() => setIsQrZoomed(false)}
                    className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm"
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="bg-slate-900 border border-cyan-500/40 rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl"
                    >
                      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                        <div className="flex items-center gap-2">
                          <Landmark className="w-4 h-4 text-cyan-400" />
                          <h3 className="text-sm font-bold text-white">Quét Mã VietQR Thanh Toán</h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsQrZoomed(false)}
                          className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="w-72 h-72 sm:w-80 sm:h-80 mx-auto bg-white p-3 rounded-2xl shadow-lg flex items-center justify-center">
                        <img
                          src={vietQrUrl}
                          alt="Mã VietQR phóng to"
                          className="w-full h-full object-contain"
                        />
                      </div>

                      <div className="text-xs space-y-1.5 bg-slate-950 border border-slate-800 rounded-2xl p-3.5">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Ngân hàng:</span>
                          <span className="font-bold text-cyan-300">{bankName}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Số tài khoản:</span>
                          <span className="font-mono font-bold text-white">{accountNumber}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Chủ tài khoản:</span>
                          <span className="font-semibold text-slate-200">{accountName}</span>
                        </div>
                        <div className="flex justify-between gap-2 pt-1 border-t border-slate-800">
                          <span className="text-slate-400">Số tiền thanh toán:</span>
                          <span className="font-mono font-black text-base text-emerald-400">{formatVnd(qrAmount)}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400">Nội dung CK:</span>
                          <span className="font-mono font-bold text-amber-300">{transferNote}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsQrZoomed(false)}
                        className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                      >
                        Đóng màn hình phóng to
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 text-center space-y-2">
            <div className="w-28 h-28 mx-auto bg-white p-2 rounded-lg flex items-center justify-center shadow-md">
              <QrCode className="w-full h-full text-slate-900" />
            </div>
            <p className="text-[11px] font-semibold text-slate-300">
              Quét mã VNPAY QR trên màn hình hiển thị phụ
            </p>
            <p className="text-[10px] text-slate-500 font-mono">
              Auto-detect thanh toán qua WebSocket
            </p>
          </div>
        )}

        {/* Warning if shift is not opened */}
        {!currentShift && (
          <button
            type="button"
            onClick={() => onOpenShiftModal?.()}
            className="w-full text-left p-3 bg-amber-950/50 hover:bg-amber-900/50 border border-amber-500/50 rounded-xl flex items-center gap-2.5 text-xs text-amber-200 transition-colors cursor-pointer"
          >
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-400" />
            <p className="leading-snug">
              <strong>Chưa mở ca bán hàng.</strong> Bấm vào đây để mở ca &amp; nhập quỹ đầu ca trước khi thanh toán.
            </p>
          </button>
        )}

        {/* Warning if missing serials */}
        {missingSerialCount > 0 && (
          <div className="p-3 bg-amber-950/40 border border-amber-600/40 rounded-xl flex items-center gap-2.5 text-xs text-amber-300">
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-400" />
            <p className="leading-snug">
              Còn <strong>{missingSerialCount}</strong> sản phẩm chưa được gán mã Serial / IMEI. Vui lòng gán đủ để thanh toán.
            </p>
          </div>
        )}
      </div>

      {/* Checkout Submit Action (F9) */}
      <div className="p-4 border-t border-slate-800 bg-slate-950">
        <button
          type="button"
          disabled={isCheckoutDisabled}
          onClick={onCheckout}
          className={`w-full py-3.5 disabled:bg-slate-800 disabled:text-slate-600 text-white font-extrabold text-sm rounded-xl transition-all flex items-center justify-center gap-2 shadow-xl cursor-pointer disabled:cursor-not-allowed active:scale-[0.99] ${
            tabMode === 'EXCHANGE_RETURN'
              ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/25'
              : 'bg-blue-600 hover:bg-blue-500 shadow-blue-600/25'
          }`}
        >
          {isProcessing ? (
            <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin"></div>
          ) : (
            <>
              <span>
                {tabMode === 'EXCHANGE_RETURN'
                  ? effectiveAmountDue < 0
                    ? 'HOÀN TIỀN & IN PHIẾU ĐỔI/TRẢ'
                    : effectiveAmountDue > 0
                      ? 'THU THÊM & IN PHIẾU ĐỔI/TRẢ'
                      : 'XÁC NHẬN ĐỔI/TRẢ & IN PHIẾU'
                  : tabMode === 'CLICK_COLLECT'
                    ? 'BÀN GIAO & IN HÓA ĐƠN'
                    : 'THANH TOÁN & IN HÓA ĐƠN'}
              </span>
              <kbd
                className={`px-1.5 py-0.5 text-white text-[11px] rounded font-mono font-bold ${
                  tabMode === 'EXCHANGE_RETURN' ? 'bg-amber-800' : 'bg-blue-800'
                }`}
              >
                F9
              </kbd>
            </>
          )}
        </button>
      </div>

      {/* Customer Modal */}
      {showCustomerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <h4 className="font-bold text-sm text-slate-100 flex items-center gap-2">
              <User className="w-4 h-4 text-blue-400" />
              Thông tin khách hàng & Tra cứu CRM
            </h4>
            <form onSubmit={handleSaveCustomer} className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Số điện thoại (Tùy chọn cho khách lẻ):</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={phoneInput}
                    onChange={(e) => {
                      setPhoneInput(e.target.value);
                      setCrmResult(null);
                      if (customerError) setCustomerError('');
                    }}
                    placeholder="VD: 0909000005"
                    className="flex-1 px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-blue-500 font-mono"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={handleLookupCustomer}
                    disabled={isLookingUpCrm}
                    className="px-3 py-2 bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-indigo-300 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Search className="w-3.5 h-3.5" />
                    {isLookingUpCrm ? 'Đang tìm...' : 'Tra cứu'}
                  </button>
                </div>
              </div>

              {/* CRM Lookup Result */}
              {crmResult?.found && (
                <div className="p-3 bg-emerald-950/30 border border-emerald-500/30 rounded-xl space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5" />
                      Khách hàng quen ({crmResult.summary?.totalCompletedOrders || 0} đơn hoàn tất)
                    </span>
                    <span className="font-mono font-bold text-emerald-400">
                      {formatVnd(crmResult.summary?.totalSpent || 0)}
                    </span>
                  </div>
                  {crmResult.summary?.warrantyCount > 0 && (
                    <div className="flex items-center gap-1.5 text-[11px] text-amber-300">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Có {crmResult.summary.warrantyCount} phiếu bảo hành ghi nhận trên hệ thống</span>
                    </div>
                  )}
                  {Array.isArray(crmResult.recentOrders) && crmResult.recentOrders.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-emerald-500/20 max-h-28 overflow-y-auto">
                      <p className="text-[11px] text-slate-400">Lịch sử gần nhất:</p>
                      {crmResult.recentOrders.slice(0, 5).map((ord, idx) => (
                        <div key={ord._id || ord.orderCode || idx} className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                          <span className="font-mono text-slate-200 shrink-0">{ord.orderCode}</span>
                          <span className="text-slate-400 truncate flex-1">{ord.firstItemName || ord.orderStatus}</span>
                          <span className="font-mono text-emerald-300 shrink-0">{formatVnd(ord.totalAmount || 0)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {crmResult && !crmResult.found && (
                <div className="p-2.5 bg-slate-950/70 border border-slate-800 rounded-xl text-[11px] text-slate-400">
                  Chưa có lịch sử mua hàng với số điện thoại này — thu ngân nhập tên bên dưới để lưu thông tin kích hoạt E-Warranty.
                </div>
              )}

              <div>
                <label className="text-xs text-slate-400 block mb-1">Họ và tên khách:</label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Khách vãng lai"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Địa chỉ (Tùy chọn):</label>
                <input
                  type="text"
                  value={addressInput}
                  onChange={(e) => setAddressInput(e.target.value)}
                  placeholder="Số nhà, đường, quận/huyện..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
              {customerError && (
                <p className="text-xs text-rose-400">{customerError}</p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCustomerModal(false)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 text-xs font-semibold rounded-lg hover:bg-slate-700"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 bg-blue-600 text-white text-xs font-bold rounded-lg hover:bg-blue-500"
                >
                  Xác nhận
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PosCheckoutPanel;
