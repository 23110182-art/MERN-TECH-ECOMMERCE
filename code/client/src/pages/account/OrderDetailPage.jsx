import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Package,
  Store,
  MapPin,
  Phone,
  ShieldCheck,
  CreditCard,
  CheckCircle2,
  ExternalLink,
  AlertCircle,
  Star,
  Send,
  Wrench,
  Truck,
  XCircle,
  Edit3
} from 'lucide-react';
import { orderService } from '../../features/orders/services/orderService.js';
import { reviewService } from '../../features/reviews/services/reviewService.js';
import userService from '../../features/users/services/userService.js';
import complaintService from '../../features/complaints/services/complaintService.js';
import CustomerSupportModal from '../../features/complaints/components/CustomerSupportModal.jsx';
import Toast from '../../components/common/Toast.jsx';

const DELIVERY_EVENT_LABELS = {
  ASSIGNED: 'Cửa hàng đã phân công shipper giao hàng',
  IN_TRANSIT: 'Shipper đang trên đường giao hàng',
  FAILED: 'Giao hàng chưa thành công — Cửa hàng sẽ liên hệ xử lý',
  DELIVERED: 'Giao hàng thành công',
  RETURNED: 'Đơn hàng đã hoàn về cửa hàng'
};

const REVIEW_TAGS = [
  'Tư vấn nhiệt tình',
  'Máy nguyên seal',
  'Thanh toán nhanh gọn',
  'Chi nhánh sạch đẹp'
];

export const OrderDetailPage = () => {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [existingReview, setExistingReview] = useState(null);
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [selectedTags, setSelectedTags] = useState(['Tư vấn nhiệt tình']);
  const [comment, setComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [supportSerial, setSupportSerial] = useState('');
  const [supportBanner, setSupportBanner] = useState('');
  const [orderComplaints, setOrderComplaints] = useState([]);
  const [toast, setToast] = useState(null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [addrForm, setAddrForm] = useState({ fullName: '', phone: '', address: '' });
  const [updatingAddr, setUpdatingAddr] = useState(false);
  const [addrError, setAddrError] = useState('');

  useEffect(() => {
    let ignore = false;
    const fetchOrderDetail = async () => {
      try {
        setError('');
        const [detail, myReviews, myComplaints] = await Promise.all([
          orderService.getMyOrderDetail(id),
          reviewService.getMyReviews().catch(() => []),
          complaintService.getMyRequests().catch(() => [])
        ]);
        if (!ignore) {
          setOrder(detail);
          const matched = (myReviews || []).find(
            (r) => String(r.orderId) === String(detail?._id || detail?.id || '')
          );
          setExistingReview(matched || null);
          const relatedComplaints = (Array.isArray(myComplaints) ? myComplaints : []).filter(
            (c) => c.orderCode && detail?.orderCode && c.orderCode === detail.orderCode
          );
          setOrderComplaints(relatedComplaints);
        }
      } catch (err) {
        if (!ignore) {
          setError(
            err.response?.data?.message ||
              err.message ||
              'Không thể tải chi tiết đơn hàng.'
          );
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    };

    fetchOrderDetail();
    return () => {
      ignore = true;
    };
  }, [id]);

  const handleToggleTag = (tag) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    if (!order?._id && !order?.id) return;
    setSubmittingReview(true);
    setReviewError('');
    try {
      const created = await reviewService.createReview({
        orderId: order._id || order.id,
        rating,
        tags: selectedTags,
        comment: comment.trim()
      });
      setExistingReview(created);
    } catch (err) {
      setReviewError(
        err.response?.data?.message || err.message || 'Không thể gửi đánh giá. Vui lòng thử lại.'
      );
    } finally {
      setSubmittingReview(false);
    }
  };

  const formatPrice = (price) => {
    return new Intl.NumberFormat('vi-VN', {
      style: 'currency',
      currency: 'VND'
    }).format(price || 0);
  };

  const formatDate = (dateString) => {
    if (!dateString) return '—';
    const date = new Date(dateString);
    return date.toLocaleDateString('vi-VN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  // 4-step Stepper Progress calculation
  const getStepProgress = (status) => {
    switch (status) {
      case 'PENDING':
        return 1;
      case 'CONFIRMED':
      case 'PROCESSING':
        return 2;
      case 'READY_FOR_PICKUP':
      case 'READY_FOR_SHIPPING':
      case 'SHIPPING':
        return 3;
      case 'COMPLETED':
      case 'PARTIALLY_RETURNED':
      case 'RETURNED':
        return 4;
      default:
        return 1;
    }
  };

  const isClickAndCollect =
    order?.orderType === 'CLICK_COLLECT' || order?.fulfillmentMethod === 'CLICK_COLLECT';

  const steps = [
    { step: 1, label: 'Đã đặt hàng', desc: 'Đơn hàng đã được tiếp nhận' },
    { step: 2, label: 'Xác nhận & Phân bổ', desc: 'Chi nhánh đã kiểm tra và chuẩn bị máy' },
    isClickAndCollect
      ? { step: 3, label: 'Sẵn sàng nhận tại quầy', desc: 'Chi nhánh đã chuẩn bị xong, mời bạn đến nhận máy' }
      : { step: 3, label: 'Đang vận chuyển', desc: 'Kiện hàng đang trên đường giao' },
    isClickAndCollect
      ? { step: 4, label: 'Đã nhận máy', desc: 'Hoàn tất đơn hàng & kích hoạt bảo hành' }
      : { step: 4, label: 'Giao thành công', desc: 'Hoàn tất đơn hàng & kích hoạt bảo hành' }
  ];

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-20 text-center">
        <div className="w-10 h-10 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-xs text-slate-500 font-semibold">Đang tải chi tiết đơn hàng...</p>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16 text-center">
        <div className="p-6 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs max-w-md mx-auto mb-6">
          <AlertCircle className="w-6 h-6 mx-auto mb-2 text-red-600" />
          <p className="font-bold text-sm">Không tìm thấy đơn hàng</p>
          <p className="mt-1">{error || 'Đơn hàng không tồn tại hoặc bạn không có quyền xem.'}</p>
        </div>
        <Link
          to="/account/orders"
          className="inline-flex items-center gap-2 text-xs font-bold text-blue-600 hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại danh sách đơn hàng</span>
        </Link>
      </div>
    );
  }

  const currentStep = getStepProgress(order.orderStatus);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header Back & Code */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <Link
            to="/account/orders"
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
            title="Quay lại danh sách"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-500">Mã đơn hàng:</span>
              <span className="font-mono font-black text-lg text-blue-600">
                {order.orderCode}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Thời gian đặt: {formatDate(order.createdAt)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {order.orderStatus === 'PENDING' && (
            <button
              type="button"
              onClick={() => {
                setCancelReason('');
                setCancelError('');
                setCancelModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5 text-rose-600" />
              <span>Hủy đơn hàng</span>
            </button>
          )}
          {order.fulfillmentMethod !== 'CLICK_COLLECT' &&
            ['PENDING', 'PROCESSING'].includes(order.orderStatus) && (
              <button
                type="button"
                onClick={async () => {
                  setAddrError('');
                  setAddrForm({
                    fullName: order.shippingAddress?.fullName || order.customerInfo?.fullName || '',
                    phone: order.shippingAddress?.phone || order.customerInfo?.phone || '',
                    address: order.shippingAddress?.address || order.customerInfo?.address || ''
                  });
                  setAddressModalOpen(true);
                  try {
                    const prof = await userService.getMyProfile();
                    if (Array.isArray(prof?.addresses)) setSavedAddresses(prof.addresses);
                  } catch {
                    // ignore
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-blue-600" />
                <span>Đổi địa chỉ giao</span>
              </button>
            )}
          {order.orderStatus !== 'CANCELLED' && (
            <button
              type="button"
              onClick={() => {
                setSupportSerial(order.items?.[0]?.serialsAssigned?.[0] || '');
                setSupportModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5 text-amber-600" />
              <span>Yêu cầu BH / Đổi trả</span>
            </button>
          )}
          <span className="text-xs font-semibold text-slate-500">Trạng thái:</span>
          <span
            className={`px-3 py-1 rounded-full text-xs font-black ${
              order.orderStatus === 'COMPLETED'
                ? 'bg-emerald-100 text-emerald-800'
                : order.orderStatus === 'READY_FOR_PICKUP'
                ? 'bg-purple-100 text-purple-800'
                : order.orderStatus === 'READY_FOR_SHIPPING' || order.orderStatus === 'SHIPPING'
                ? 'bg-indigo-100 text-indigo-800'
                : order.orderStatus === 'PROCESSING' || order.orderStatus === 'CONFIRMED'
                ? 'bg-blue-100 text-blue-800'
                : order.orderStatus === 'PARTIALLY_RETURNED'
                ? 'bg-orange-100 text-orange-800'
                : order.orderStatus === 'RETURNED'
                ? 'bg-rose-100 text-rose-800'
                : order.orderStatus === 'CANCELLED'
                ? 'bg-red-100 text-red-800'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {order.orderStatus === 'COMPLETED'
              ? 'ĐÃ HOÀN TẤT'
              : order.orderStatus === 'SHIPPING'
              ? 'ĐANG GIAO HÀNG'
              : order.orderStatus === 'READY_FOR_SHIPPING'
              ? 'SẴN SÀNG GIAO HÀNG'
              : order.orderStatus === 'READY_FOR_PICKUP'
              ? 'SẴN SÀNG NHẬN TẠI QUẦY'
              : order.orderStatus === 'PARTIALLY_RETURNED'
              ? 'TRẢ HÀNG MỘT PHẦN'
              : order.orderStatus === 'RETURNED'
              ? 'ĐÃ TRẢ HÀNG'
              : order.orderStatus === 'CONFIRMED'
              ? 'ĐÃ XÁC NHẬN'
              : order.orderStatus === 'PROCESSING'
              ? 'ĐANG XỬ LÝ'
              : order.orderStatus === 'PARTIALLY_RETURNED'
              ? 'HOÀN TRẢ MỘT PHẦN'
              : order.orderStatus === 'RETURNED'
              ? 'ĐÃ HOÀN TRẢ'
              : order.orderStatus === 'CANCELLED'
              ? 'ĐÃ HỦY'
              : 'CHỜ XÁC NHẬN'}
          </span>
        </div>
      </div>

      {supportBanner && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{supportBanner}</span>
          </div>
          <Link
            to="/account/profile"
            className="text-emerald-900 underline font-bold hover:text-emerald-700"
          >
            Xem tại Hồ sơ →
          </Link>
        </div>
      )}

      {orderComplaints.length > 0 && (
        <div className="bg-white rounded-3xl border border-amber-200/80 p-5 shadow-xs space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-amber-800">
            Yêu cầu Bảo hành / Hỗ trợ của đơn này ({orderComplaints.length})
          </h3>
          <div className="space-y-2">
            {orderComplaints.map((c) => (
              <div
                key={c._id}
                className="p-3 rounded-2xl bg-amber-50/50 border border-amber-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-blue-600">{c.complaintCode}</span>
                    <span className="font-semibold text-slate-800">{c.description}</span>
                  </div>
                  {c.resolutionNote && (
                    <p className="text-[11px] text-emerald-700 mt-1">
                      <strong>Phản hồi chi nhánh:</strong> {c.resolutionNote}
                    </p>
                  )}
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 shrink-0 self-start sm:self-center">
                  {c.status === 'OPEN'
                    ? 'Chờ tiếp nhận'
                    : c.status === 'INVESTIGATING'
                    ? 'Đang xử lý'
                    : c.status === 'RESOLVED'
                    ? 'Đã giải quyết'
                    : c.status === 'CLOSED'
                    ? 'Đã đóng'
                    : c.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4-Step Stepper Card */}
      {order.orderStatus !== 'CANCELLED' && (
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-6">
            Tiến độ đơn hàng
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 relative">
            {steps.map((st) => {
              const isPassed = currentStep >= st.step;
              const isCurrent = currentStep === st.step;

              return (
                <div key={st.step} className="flex flex-col items-start gap-2 relative">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black transition-colors ${
                        isPassed
                          ? 'bg-blue-600 text-white shadow-md shadow-blue-500/30'
                          : 'bg-slate-100 text-slate-400 border border-slate-200'
                      }`}
                    >
                      {isPassed ? <CheckCircle2 className="w-4 h-4" /> : st.step}
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        isCurrent
                          ? 'text-blue-600'
                          : isPassed
                          ? 'text-slate-900'
                          : 'text-slate-400'
                      }`}
                    >
                      {st.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 pl-9 leading-relaxed">
                    {st.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Delivery Tracking Timeline */}
      {order.delivery && (
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <Truck className="w-4 h-4 text-blue-600" />
              <span>Tiến trình vận đơn</span>
            </h2>
            <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200">
              {order.delivery.trackingCode}
            </span>
          </div>
          <ol className="space-y-2 border-l-2 border-blue-200 pl-3.5 text-xs text-slate-700">
            {[...(order.delivery.events || [])].reverse().map((ev, idx) => (
              <li key={`${ev.at}-${idx}`}>
                <p className="font-semibold text-slate-900">
                  {DELIVERY_EVENT_LABELS[ev.status] || ev.status}
                </p>
                <p className="text-[11px] text-slate-400">{formatDate(ev.at)}</p>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Order Info Grid (Fulfillment & Payment) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Branch / Fulfillment Card */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
            <Store className="w-4 h-4 text-blue-600" />
            <span>Chi nhánh phục vụ</span>
          </div>

          {order.branchId ? (
            <div className="space-y-2 text-xs text-slate-600">
              <p className="font-bold text-slate-900 text-sm">{order.branchId.name || order.branchId.branchName}</p>
              <div className="flex items-start gap-2">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                <span>{order.branchId.address}</span>
              </div>
              {order.branchId.phone && (
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="font-semibold">{order.branchId.phone}</span>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">Đơn hàng phân bổ tự động từ kho tổng TechOne.</p>
          )}

          {/* Customer / Delivery Info */}
          <div className="pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
            <span className="font-bold text-slate-900 block mb-1">Thông tin nhận hàng:</span>
            <p>
              <span className="text-slate-400">Người nhận:</span>{' '}
              <span className="font-semibold text-slate-800">
                {order.customerInfo?.fullName || 'Khách hàng'}
              </span>
            </p>
            <p>
              <span className="text-slate-400">Số điện thoại:</span>{' '}
              <span className="font-semibold text-slate-800">
                {order.customerInfo?.phone || '—'}
              </span>
            </p>
            <p>
              <span className="text-slate-400">Địa chỉ giao:</span>{' '}
              <span className="font-semibold text-slate-800">
                {order.customerInfo?.address || 'Nhận tại cửa hàng (Click & Collect)'}
              </span>
            </p>
          </div>
        </div>

        {/* Payment Summary Card */}
        <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
            <CreditCard className="w-4 h-4 text-emerald-600" />
            <span>Thanh toán & Hóa đơn</span>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Phương thức thanh toán:</span>
              <span className="font-bold text-slate-900 uppercase">
                {order.paymentMethod || 'CASH'}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Trạng thái thanh toán:</span>
              <span
                className={`font-bold ${
                  order.paymentStatus === 'PAID' ? 'text-emerald-600' : 'text-amber-600'
                }`}
              >
                {order.paymentStatus === 'PAID' ? 'Đã thanh toán' : 'Chưa thanh toán'}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Phí vận chuyển:</span>
              <span className="font-bold text-emerald-600">Miễn phí</span>
            </div>
            <div className="pt-3 border-t border-slate-100 flex justify-between items-baseline">
              <span className="text-sm font-bold text-slate-900">Tổng thanh toán:</span>
              <span className="text-2xl font-black text-blue-600">
                {formatPrice(order.totalAmount)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Ordered Items Table with Serial / IMEI & Warranty Link */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <Package className="w-4 h-4 text-blue-600" />
            <span>Danh sách sản phẩm ({order.items?.length || 0})</span>
          </h2>
          <span className="text-xs text-slate-400">Kèm mã kích hoạt bảo hành điện tử</span>
        </div>

        <div className="divide-y divide-slate-100">
          {order.items?.map((item, idx) => (
            <div key={idx} className="py-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="font-bold text-sm text-slate-900">{item.productName}</p>
                  <p className="text-xs text-slate-400 font-mono">Mã SKU: {item.sku}</p>
                </div>

                <div className="flex items-center gap-6 text-xs text-right">
                  <div>
                    <span className="text-slate-400">Đơn giá:</span>{' '}
                    <span className="font-semibold text-slate-800">
                      {formatPrice(item.unitPrice)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Số lượng:</span>{' '}
                    <span className="font-bold text-slate-900">{item.quantity}</span>
                  </div>
                  <div className="min-w-[120px]">
                    <span className="text-slate-400 block text-[10px]">Thành tiền:</span>
                    <span className="text-sm font-black text-blue-600">
                      {formatPrice(item.subtotal || item.unitPrice * item.quantity)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Serial Numbers and Warranty CTA */}
              {item.serialsAssigned && item.serialsAssigned.length > 0 && (
                <div className="p-3 rounded-2xl bg-purple-50/70 border border-purple-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-purple-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-purple-600" />
                      <span>Serial/IMEI máy đã bàn giao:</span>
                    </span>
                    {item.serialsAssigned.map((serial, sIdx) => (
                      <span
                        key={sIdx}
                        className="px-2.5 py-1 rounded-lg bg-white border border-purple-300 font-mono text-xs font-bold text-purple-800 shadow-2xs"
                      >
                        {serial}
                      </span>
                    ))}
                  </div>

                  {item.serialsAssigned.map((serial, sIdx) => (
                    <Link
                      key={sIdx}
                      to={`/warranty-check?serial=${encodeURIComponent(serial)}`}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition-colors cursor-pointer shrink-0 shadow-xs"
                    >
                      <span>Tra cứu bảo hành</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="mt-4 rounded-2xl bg-slate-50 border border-slate-200/80 px-4 py-3 text-[11px] text-slate-600 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
          <span>
            <strong>Chính sách Đổi trả &amp; Bảo hành:</strong> Hỗ trợ đổi/trả thiết bị trong vòng <strong>30 ngày</strong> kể từ ngày nhận máy (theo thẩm định tình trạng thực tế của chi nhánh) và bảo hành chính hãng <strong>12 tháng</strong> theo Serial/IMEI.
          </span>
        </div>
      </div>

      {cancelModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !cancelling && setCancelModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setCancelling(true);
              setCancelError('');
              try {
                const updated = await orderService.cancelMyOrder(order._id || order.id, cancelReason.trim());
                setOrder((prev) => ({
                  ...prev,
                  ...updated,
                  orderStatus: 'CANCELLED'
                }));
                setCancelModalOpen(false);
                setSupportBanner('Đã hủy đơn hàng thành công và hoàn trả giữ chỗ tồn kho.');
              } catch (err) {
                setCancelError(
                  err?.response?.data?.error?.message ||
                    err?.response?.data?.message ||
                    'Không thể hủy đơn hàng này.'
                );
              } finally {
                setCancelling(false);
              }
            }}
            className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-6 shadow-2xl space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900">Xác nhận hủy đơn hàng {order.orderCode}</h3>
            <p className="text-xs text-slate-500">
              Đơn hàng đang ở trạng thái Chờ xử lý (PENDING). Sau khi hủy, hệ thống sẽ hoàn trả giữ chỗ tồn kho ngay lập tức.
            </p>
            {cancelError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
                {cancelError}
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Lý do hủy đơn (tùy chọn)</label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ví dụ: Đổi ý mua phiên bản khác / Nhập nhầm địa chỉ..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancelModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={cancelling}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {cancelling ? 'Đang hủy...' : 'Xác nhận hủy đơn'}
              </button>
            </div>
          </form>
        </div>
      )}

      {addressModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !updatingAddr && setAddressModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setUpdatingAddr(true);
              setAddrError('');
              try {
                const updated = await orderService.updateMyShippingAddress(order._id || order.id, addrForm);
                setOrder((prev) => ({
                  ...prev,
                  shippingAddress: updated?.shippingAddress || addrForm,
                  customerInfo: updated?.customerInfo || { ...prev.customerInfo, ...addrForm }
                }));
                setAddressModalOpen(false);
                setSupportBanner('Đã cập nhật thông tin địa chỉ giao hàng thành công.');
              } catch (err) {
                setAddrError(
                  err?.response?.data?.error?.message ||
                    err?.response?.data?.message ||
                    'Không thể cập nhật địa chỉ giao hàng.'
                );
              } finally {
                setUpdatingAddr(false);
              }
            }}
            className="w-full max-w-lg bg-white rounded-3xl border border-slate-200 p-6 shadow-2xl space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900">Đổi địa chỉ giao hàng ({order.orderCode})</h3>
            {savedAddresses.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-slate-500 uppercase">Chọn nhanh từ Sổ địa chỉ:</span>
                <div className="flex flex-wrap gap-2">
                  {savedAddresses.map((a, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        setAddrForm({
                          fullName: a.fullName || '',
                          phone: a.phone || '',
                          address: a.address || ''
                        })
                      }
                      className="px-3 py-1.5 rounded-xl border border-slate-200 hover:border-blue-500 bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      {a.label || a.fullName}: {a.address}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {addrError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
                {addrError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Họ tên người nhận</label>
                <input
                  type="text"
                  required
                  value={addrForm.fullName}
                  onChange={(e) => setAddrForm((p) => ({ ...p, fullName: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Số điện thoại</label>
                <input
                  type="tel"
                  required
                  value={addrForm.phone}
                  onChange={(e) => setAddrForm((p) => ({ ...p, phone: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Địa chỉ giao hàng chi tiết</label>
              <input
                type="text"
                required
                value={addrForm.address}
                onChange={(e) => setAddrForm((p) => ({ ...p, address: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={updatingAddr}
                onClick={() => setAddressModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={updatingAddr}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {updatingAddr ? 'Đang lưu...' : 'Lưu địa chỉ mới'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customer Review Section (UC-CUS-03) */}
      {['COMPLETED', 'PARTIALLY_RETURNED'].includes(order.orderStatus) && (
        <div id="review" className="bg-white rounded-3xl border border-amber-200/80 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Star className="w-5 h-5 fill-amber-400 text-amber-400" />
              <h2 className="text-sm font-black text-slate-900">
                Đánh giá trải nghiệm mua hàng &amp; nhân viên phục vụ
              </h2>
            </div>
            {existingReview && (
              <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold">
                Đã gửi đánh giá
              </span>
            )}
          </div>

          {existingReview ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((num) => (
                  <Star
                    key={num}
                    className={`w-5 h-5 ${
                      num <= existingReview.rating
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-200'
                    }`}
                  />
                ))}
                <span className="ml-2 font-black text-slate-900 text-sm">
                  {existingReview.rating}/5 sao
                </span>
              </div>
              {existingReview.tags?.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {existingReview.tags.map((t) => (
                    <span
                      key={t}
                      className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-semibold"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
              {existingReview.comment && (
                <p className="p-3 rounded-2xl bg-slate-50 text-slate-700 leading-relaxed">
                  “{existingReview.comment}”
                </p>
              )}
              <p className="text-slate-400">
                Cảm ơn bạn! Đánh giá của bạn được ghi nhận trực tiếp vào chất lượng phục vụ tại chi nhánh.
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmitReview} className="space-y-4">
              {reviewError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                  {reviewError}
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-slate-600 mb-2">
                  Chấm mức độ hài lòng của bạn:
                </p>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((num) => {
                    const active = num <= (hoverRating || rating);
                    return (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setRating(num)}
                        onMouseEnter={() => setHoverRating(num)}
                        onMouseLeave={() => setHoverRating(0)}
                        className="p-1 cursor-pointer transition-transform hover:scale-110"
                      >
                        <Star
                          className={`w-7 h-7 ${
                            active ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                          }`}
                        />
                      </button>
                    );
                  })}
                  <span className="ml-2 text-xs font-bold text-amber-700">
                    {(hoverRating || rating) === 5
                      ? 'Tuyệt vời (5★)'
                      : `${hoverRating || rating}/5 sao`}
                  </span>
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-600 mb-2">Điểm bạn hài lòng:</p>
                <div className="flex flex-wrap gap-2">
                  {REVIEW_TAGS.map((tag) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleToggleTag(tag)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue-300'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <textarea
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Chia sẻ thêm cảm nhận về tư vấn viên, tình trạng máy lúc nhận tại quầy..."
                  className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submittingReview}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:bg-slate-300 text-white text-xs font-black shadow-md shadow-amber-500/20 transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{submittingReview ? 'Đang gửi...' : 'Gửi đánh giá'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}
      {/* Customer Support Modal (UC-CUS-04) */}
      <CustomerSupportModal
        key={`${order.orderCode}-${supportSerial}-${supportModalOpen}`}
        open={supportModalOpen}
        onClose={() => setSupportModalOpen(false)}
        initialOrderCode={order.orderCode}
        initialSerialNumber={supportSerial}
        initialRequestType="WARRANTY_REQUEST"
        onSubmitted={(created) => {
          if (created) {
            setOrderComplaints((prev) => [created, ...prev]);
            const msg = `Đã gửi yêu cầu ${created.complaintCode} tới chi nhánh phụ trách!`;
            setSupportBanner(msg);
            setToast({
              type: 'success',
              title: 'Gửi yêu cầu hỗ trợ thành công',
              message: msg
            });
          }
        }}
      />

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
};

export default OrderDetailPage;
