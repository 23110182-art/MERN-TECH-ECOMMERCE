import { useState, useEffect, useMemo } from 'react';
import useUserLocation from '../../features/branches/hooks/useUserLocation.js';
import BranchMapModal from '../../features/branches/components/BranchMapModal.jsx';
import {
  extractBranchCoordinates,
  calculateDistanceKm,
  formatDistance,
  getGoogleMapsDirectionsUrl
} from '../../features/branches/utils/geoUtils.js';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  Truck,
  Store,
  CreditCard,
  Banknote,
  ShieldCheck,
  CheckCircle2,
  ChevronRight,
  ShoppingBag,
  ArrowLeft,
  AlertCircle,
  Loader2,
  MapPin,
  Phone,
  User,
  FileText,
  Compass,
  Navigation
} from 'lucide-react';
import { clearCart } from '../../store/slices/cartSlice.js';
import { branchService } from '../../features/branches/services/branchService.js';
import { cartService } from '../../features/cart/services/cartService.js';
import { orderService } from '../../features/orders/services/orderService.js';
import { loyaltyService } from '../../features/loyalty/services/loyaltyService.js';
import { toB2cCheckoutPayload } from '../../features/orders/services/orderAdapter.js';
import { usePromotionQuote } from '../../features/promotions/hooks/usePromotionQuote.js';
import PromotionField from '../../features/promotions/components/PromotionField.jsx';
import { getSelectedBranchId, saveSelectedBranch } from '../../utils/selectedBranch.js';
import inventoryService from '../../features/inventory/services/inventoryService.js';
import { userService } from '../../features/users/services/userService.js';

export const CheckoutPage = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const urlMode = searchParams.get('mode');
  const urlBranchId = searchParams.get('branchId') || getSelectedBranchId();

  const { items, totalAmount, totalQuantity } = useSelector((state) => state.cart);
  const authUser = useSelector((state) => state.auth?.user);

  // Delivery options: 'DELIVERY' (Giao tận nơi) hoặc 'CLICK_COLLECT' (Nhận tại cửa hàng)
  const [deliveryType, setDeliveryType] = useState(
    urlMode === 'CLICK_COLLECT' ? 'CLICK_COLLECT' : 'DELIVERY'
  );
  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState(urlBranchId);
  const [activeMapBranch, setActiveMapBranch] = useState(null);
  const [branchStockInfo, setBranchStockInfo] = useState({});
  const [stockLoading, setStockLoading] = useState(false);
  const [autoSwitchedNotice, setAutoSwitchedNotice] = useState('');
  const [savedAddresses, setSavedAddresses] = useState(
    Array.isArray(authUser?.addresses) ? authUser.addresses : []
  );
  const [selectedAddressIdx, setSelectedAddressIdx] = useState(null);
  const [shippingCoords, setShippingCoords] = useState(null);

  // Geolocation auto-detection
  const { userCoords, loading: geoLoading, requestLocation } = useUserLocation(true);

  // Compute distance, real stock & sort branches
  const sortedBranches = useMemo(() => {
    const hasStockMap = Object.keys(branchStockInfo).length > 0;
    const list = branches.map((b) => {
      const coords = extractBranchCoordinates(b);
      const distanceKm =
        userCoords && coords
          ? calculateDistanceKm(userCoords.lat, userCoords.lng, coords.lat, coords.lng)
          : null;
      const stockData = branchStockInfo[String(b._id)];
      const hasEnoughStock = hasStockMap ? Boolean(stockData?.hasEnoughStock) : true;
      const missingSkus = stockData?.missingSkus || [];
      return { ...b, coords, distanceKm, hasEnoughStock, missingSkus };
    });

    return list.sort((a, b) => {
      if (a.hasEnoughStock !== b.hasEnoughStock) {
        return Number(b.hasEnoughStock) - Number(a.hasEnoughStock);
      }
      if (userCoords && a.distanceKm !== null && b.distanceKm !== null) {
        return a.distanceKm - b.distanceKm;
      }
      return 0;
    });
  }, [branches, userCoords, branchStockInfo]);

  // Customer form inputs
  const [fullName, setFullName] = useState(authUser?.fullName || '');
  const [phone, setPhone] = useState(authUser?.phone || '');
  const [email, setEmail] = useState(authUser?.email || '');
  const [address, setAddress] = useState(authUser?.address || '');
  const [note, setNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('VNPAY');
  const promotion = usePromotionQuote({ items, branchId: selectedBranchId, phone });
  const checkoutTotal = promotion.quote?.totalAmount ?? totalAmount;
  const [loyaltyProgram, setLoyaltyProgram] = useState(null);

  useEffect(() => {
    if (authUser?.role !== 'CUSTOMER') return undefined;
    let active = true;
    loyaltyService
      .getPublicProgram()
      .then((program) => {
        if (active) setLoyaltyProgram(program);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authUser?.role]);

  const estimatedLoyaltyPoints = useMemo(() => {
    if (authUser?.role !== 'CUSTOMER') return 0;
    if (!loyaltyProgram?.enabled || !loyaltyProgram?.spendPerPoint) return 0;
    if (checkoutTotal < Number(loyaltyProgram.minOrderAmount || 0)) return 0;
    return Math.floor(checkoutTotal / Number(loyaltyProgram.spendPerPoint));
  }, [authUser?.role, loyaltyProgram, checkoutTotal]);

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [branchStockWarning, setBranchStockWarning] = useState('');

  // Load saved addresses from customer profile
  useEffect(() => {
    if (!authUser) return;
    let ignore = false;
    userService
      .getMyProfile()
      .then((profile) => {
        if (ignore || !profile) return;
        const list = Array.isArray(profile.addresses) ? profile.addresses : [];
        setSavedAddresses(list);
        if (list.length > 0) {
          const defIdx = list.findIndex((a) => a.isDefault);
          const idx = defIdx >= 0 ? defIdx : 0;
          setSelectedAddressIdx(idx);
          const chosen = list[idx];
          if (chosen) {
            if (chosen.recipientName) setFullName((prev) => prev || chosen.recipientName);
            if (chosen.phone) setPhone((prev) => prev || chosen.phone);
            if (chosen.address) setAddress((prev) => prev || chosen.address);
            if (typeof chosen.lat === 'number' && typeof chosen.lng === 'number') {
              setShippingCoords({ lat: chosen.lat, lng: chosen.lng });
            }
          }
        }
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [authUser]);

  // Geocode ngầm không chặn (Nominatim) khi địa chỉ giao hàng chưa có tọa độ cache
  useEffect(() => {
    if (deliveryType !== 'DELIVERY' || shippingCoords) return;
    const cleanAddr = address.trim();
    if (cleanAddr.length < 8) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=vn&q=${encodeURIComponent(cleanAddr)}`
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !Array.isArray(data) || data.length === 0) return;
        const lat = Number(data[0]?.lat);
        const lng = Number(data[0]?.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          setShippingCoords({ lat, lng });
        }
      } catch {
        // Non-blocking: fallback về thứ tự chi nhánh mặc định nếu Nominatim không phản hồi
      }
    }, 800);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [deliveryType, address, shippingCoords]);

  // Load real multi-SKU stock across branches for Click & Collect
  useEffect(() => {
    if (branches.length === 0 || items.length === 0) return;
    let ignore = false;

    const requiredBySku = new Map();
    for (const it of items) {
      const skuId = it.productSkuId || it.skuId;
      if (!skuId) continue;
      const key = String(skuId);
      const prev = requiredBySku.get(key) || { skuId: key, label: it.productName || it.sku || 'Sản phẩm', quantity: 0 };
      prev.quantity += Number(it.quantity || 1);
      requiredBySku.set(key, prev);
    }

    const entries = Array.from(requiredBySku.values());
    if (entries.length === 0) return;

    Promise.resolve().then(() => {
      if (!ignore) setStockLoading(true);
    });

    Promise.all(
      entries.map((entry) => inventoryService.getBranchesWithSkuStock(entry.skuId).catch(() => []))
    )
      .then((stockLists) => {
        if (ignore) return;
        const skuMaps = entries.map((entry, idx) => ({
          ...entry,
          map: new Map((stockLists[idx] || []).map((s) => [String(s.branchId), Number(s.quantity || 0)]))
        }));

        const nextInfo = {};
        for (const b of branches) {
          const bKey = String(b._id);
          let hasEnoughStock = true;
          const missingSkus = [];
          for (const entry of skuMaps) {
            const avail = entry.map.get(bKey) || 0;
            if (avail < entry.quantity) {
              hasEnoughStock = false;
              missingSkus.push(`${entry.label} (cần ${entry.quantity}, còn ${avail})`);
            }
          }
          nextInfo[bKey] = { hasEnoughStock, missingSkus };
        }
        setBranchStockInfo(nextInfo);
      })
      .finally(() => {
        if (!ignore) setStockLoading(false);
      });

    return () => {
      ignore = true;
    };
  }, [branches, items]);

  // Sync CLICK_COLLECT branch: keep Header branch if in stock, else switch to nearest in-stock branch with notice
  useEffect(() => {
    if (deliveryType !== 'CLICK_COLLECT' || stockLoading || sortedBranches.length === 0) return;
    if (Object.keys(branchStockInfo).length === 0) return;

    const currentObj = sortedBranches.find((b) => String(b._id) === String(selectedBranchId));
    if (currentObj && currentObj.hasEnoughStock) {
      return;
    }

    const fallback = sortedBranches.find((b) => b.hasEnoughStock);
    if (!fallback) return;

    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      const oldName = currentObj?.name || currentObj?.branchName;
      setSelectedBranchId(fallback._id);
      if (oldName && String(fallback._id) !== String(currentObj?._id)) {
        setAutoSwitchedNotice(
          `Showroom "${oldName}" đang chọn trên Header hiện không đủ hàng. Hệ thống đã tự động chuyển sang showroom gần nhất còn hàng: "${fallback.name || fallback.branchName}".`
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [deliveryType, stockLoading, sortedBranches, branchStockInfo, selectedBranchId]);

  useEffect(() => {
    let ignore = false;
    const fetchBranches = async () => {
      try {
        const list = await branchService.getBranches();
        const retailBranches = (Array.isArray(list) ? list : []).filter(
          (b) => !b.isHeadquarter && b.branchCode !== 'BR-HQ' && b.isActive !== false
        );
        if (!ignore && retailBranches.length > 0) {
          setBranches(retailBranches);
          const found = retailBranches.find((b) => b._id === urlBranchId);
          const activeId = found ? found._id : retailBranches[0]._id;
          setSelectedBranchId(activeId);
        }
      } catch (err) {
        console.warn('Failed to load branches for checkout:', err);
      }
    };

    fetchBranches();
    return () => {
      ignore = true;
    };
  }, [urlBranchId]);

  // Kiểm tra tồn kho thực tế khi chọn nhận tại cửa hàng (CLICK_COLLECT)
  useEffect(() => {
    if (deliveryType !== 'CLICK_COLLECT' || !selectedBranchId || items.length === 0) {
      Promise.resolve().then(() => setBranchStockWarning(''));
      return;
    }
    let cancelled = false;
    cartService
      .previewCart(items, selectedBranchId)
      .then((preview) => {
        if (cancelled) return;
        if (preview?.hasStockIssue) {
          const outItems = (preview.items || [])
            .filter((it) => !it.isActive || Number(it.availableStock || 0) < Number(it.quantity || 1))
            .map((it) => `${it.productName || it.sku} (còn ${it.availableStock || 0})`);
          setBranchStockWarning(
            `Showroom đang chọn không đủ tồn kho cho: ${outItems.join(', ')}. Vui lòng chọn showroom khác hoặc chuyển sang Giao tận nơi.`
          );
        } else {
          setBranchStockWarning('');
        }
      })
      .catch(() => {
        if (!cancelled) setBranchStockWarning('');
      });
    return () => {
      cancelled = true;
    };
  }, [deliveryType, selectedBranchId, items]);

  const handleSelectBranch = (branchId) => {
    setSelectedBranchId(branchId);
    const branch = branches.find((entry) => entry._id === branchId);
    saveSelectedBranch(branch);
    if (branch) window.dispatchEvent(new CustomEvent('techone-branch-changed', { detail: branch }));
  };

  const formatPrice = (val) => {
    return new Intl.NumberFormat('vi-VN', {
      style: 'currency',
      currency: 'VND'
    }).format(val || 0);
  };

  const handleCheckoutSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (promotion.loading || (promotion.couponCode && promotion.error)) return;

    if (items.length === 0) {
      setError('Giỏ hàng của bạn đang trống, vui lòng chọn sản phẩm trước khi thanh toán.');
      return;
    }

    if (!fullName.trim()) {
      setError('Vui lòng nhập họ và tên người nhận hàng');
      return;
    }

    const cleanPhone = phone.trim();
    const phoneRegex = /^(0|\+84)(3|5|7|8|9)[0-9]{8}$/;
    if (!cleanPhone || !phoneRegex.test(cleanPhone)) {
      setError('Số điện thoại không hợp lệ (Phải là 10 chữ số di động tại Việt Nam: 03x, 05x, 07x, 08x, 09x)');
      return;
    }

    let finalAddress;
    const chosenBranch = branches.find((b) => b._id === selectedBranchId) || branches[0];

    if (deliveryType === 'CLICK_COLLECT') {
      if (!selectedBranchId) {
        setError('Vui lòng chọn chi nhánh cửa hàng bạn muốn đến nhận máy');
        return;
      }
      finalAddress = `[Nhận tại cửa hàng] ${chosenBranch?.name || chosenBranch?.branchName || 'Chi nhánh'} - ${chosenBranch?.address || ''}${note ? ` (Ghi chú: ${note})` : ''}`;
    } else {
      if (!address.trim()) {
        setError('Vui lòng nhập địa chỉ giao hàng chi tiết (Số nhà, đường, phường/xã, quận/huyện)');
        return;
      }
      finalAddress = `${address.trim()}${note ? ` (Ghi chú: ${note})` : ''}`;
    }

    try {
      setLoading(true);

      const payload = toB2cCheckoutPayload(
        { items, selectedBranchId: selectedBranchId || chosenBranch?._id },
        {
          fullName: fullName.trim(),
          phone: cleanPhone,
          email: email.trim(),
          address: finalAddress,
          fulfillmentMethod: deliveryType,
          branchId: selectedBranchId || chosenBranch?._id,
          paymentMethod,
          ...(deliveryType === 'DELIVERY' && shippingCoords
            ? { lat: shippingCoords.lat, lng: shippingCoords.lng }
            : {})
        }
      );
      if (promotion.couponCode) payload.couponCode = promotion.couponCode;
      payload.expectedTotal = checkoutTotal;

      const createdOrder = await orderService.createB2cOrder(payload);

      // Nếu chọn thanh toán VNPAY
      if (paymentMethod === 'VNPAY' && Number(createdOrder.totalAmount) > 0) {
        try {
          const vnpayRes = await orderService.createVnpayUrl(createdOrder._id || createdOrder.id);
          if (vnpayRes?.paymentUrl) {
            dispatch(clearCart());
            window.location.href = vnpayRes.paymentUrl;
            return;
          }
        } catch (vnpayErr) {
          console.warn('Lỗi tạo URL thanh toán VNPay:', vnpayErr);
        }
        dispatch(clearCart());
        navigate('/checkout/success?error=payment_link_unavailable', { state: { order: createdOrder } });
        return;
      }

      // Thanh toán tiền mặt (CASH) hoặc fallback
      dispatch(clearCart());
      navigate('/checkout/success', {
        state: { order: createdOrder }
      });
    } catch (err) {
      if ([409, 400].includes(err.statusCode || err.response?.status)) promotion.refreshQuote();
      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          err?.message ||
          'Không thể hoàn tất đặt hàng. Vui lòng kiểm tra lại kết nối hoặc tồn kho chi nhánh.'
      );
    } finally {
      setLoading(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center">
        <div className="bg-white rounded-3xl border border-slate-200/80 p-10 shadow-xs max-w-lg mx-auto space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
            <ShoppingBag className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">Giỏ hàng của bạn đang trống</h2>
          <p className="text-xs text-slate-500">
            Hiện không có sản phẩm nào để thanh toán. Hãy chọn các thiết bị công nghệ bạn yêu thích nhé!
          </p>
          <div className="pt-2">
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-600/20 transition-all"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Tiếp tục mua sắm</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-10 py-8">
      {/* Breadcrumb Navigation */}
      <nav className="text-xs text-slate-400 mb-6 flex items-center gap-2">
        <Link to="/" className="hover:text-blue-600 transition-colors">
          Trang chủ
        </Link>
        <ChevronRight className="w-3 h-3 text-slate-300" />
        <Link to="/cart" className="hover:text-blue-600 transition-colors">
          Giỏ hàng
        </Link>
        <ChevronRight className="w-3 h-3 text-slate-300" />
        <span className="text-slate-800 font-bold">Thanh toán & Đặt hàng</span>
      </nav>

      {/* Page Title */}
      <div className="mb-8">
        <h1 className="text-2xl font-black text-slate-900 tracking-tight">
          Xác Nhận & Đặt Hàng
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Hoàn tất các bước dưới đây để nhân viên xuất kho và bàn giao thiết bị công nghệ chính hãng đến bạn.
        </p>
      </div>

      {/* Error Alert */}
      {(error || branchStockWarning) && (
        <div className="mb-6 p-4 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-3 text-xs text-red-700">
          <AlertCircle className="w-5 h-5 shrink-0 text-red-500 mt-0.5" />
          <div className="flex-1 font-medium">{error || branchStockWarning}</div>
        </div>
      )}

      <form onSubmit={handleCheckoutSubmit}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* CỘT TRÁI (7 CỘT): THÔNG TIN GIAO HÀNG & THANH TOÁN */}
          <div className="lg:col-span-7 space-y-6">
            {/* 1. Chọn hình thức nhận hàng */}
            <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-5">
              <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
                <span className="w-6 h-6 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center">
                  1
                </span>
                <h2 className="text-base font-bold text-slate-900">
                  Phương thức nhận hàng
                </h2>
              </div>

              {/* Tabs Delivery Mode */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setDeliveryType('DELIVERY')}
                  className={`p-4 rounded-2xl border text-left flex items-start gap-3 transition-all cursor-pointer ${
                    deliveryType === 'DELIVERY'
                      ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div
                    className={`p-2 rounded-xl shrink-0 ${
                      deliveryType === 'DELIVERY'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Truck className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-bold text-xs text-slate-900">
                      Giao tận nơi
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Giao hàng nhanh 2h - 48h toàn quốc
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDeliveryType('CLICK_COLLECT')}
                  className={`p-4 rounded-2xl border text-left flex items-start gap-3 transition-all cursor-pointer ${
                    deliveryType === 'CLICK_COLLECT'
                      ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div
                    className={`p-2 rounded-xl shrink-0 ${
                      deliveryType === 'CLICK_COLLECT'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Store className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-bold text-xs text-slate-900">
                      Nhận tại cửa hàng
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Click & Collect sau 15-30 phút
                    </div>
                  </div>
                </button>
              </div>

              {/* Chi nhánh xuất hàng khi chọn Giao tận nơi */}
              {deliveryType === 'DELIVERY' && sortedBranches.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    Chi nhánh xuất kho giao hàng
                  </label>
                  <select
                    value={selectedBranchId}
                    onChange={(e) => handleSelectBranch(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-500"
                  >
                    {sortedBranches.map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.name || b.branchName} — {b.address}
                        {b.distanceKm !== null ? ` (${formatDistance(b.distanceKm)})` : ''}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500">
                    Hệ thống kiểm tra tồn kho và áp dụng khuyến mãi theo chi nhánh xuất hàng đã chọn.
                  </p>
                </div>
              )}

              {/* Chi nhánh nhận máy (Khi chọn Click & Collect) */}
              {deliveryType === 'CLICK_COLLECT' && (
                <div className="space-y-3.5 pt-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="block text-xs font-bold text-slate-700">
                      Chọn chi nhánh TechOne nhận máy
                    </label>

                    {userCoords ? (
                      <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full flex items-center gap-1.5 w-fit">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        Đã định vị • Đang xếp chi nhánh gần bạn nhất
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={requestLocation}
                        disabled={geoLoading}
                        className="text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded-full flex items-center gap-1 w-fit cursor-pointer transition-colors"
                      >
                        {geoLoading ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Đang định vị...
                          </>
                        ) : (
                          <>
                            <Compass className="w-3 h-3 text-blue-600" />
                            📍 Tìm chi nhánh gần bạn nhất
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {autoSwitchedNotice && (
                    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>{autoSwitchedNotice}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAutoSwitchedNotice('')}
                        className="text-amber-600 hover:text-amber-800 font-bold text-xs cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  )}

                  <div className="space-y-2.5">
                    {sortedBranches.map((b) => {
                      const isAvailable = b.hasEnoughStock !== false;
                      return (
                      <div
                        key={b._id}
                        onClick={() => {
                          if (!isAvailable) return;
                          setAutoSwitchedNotice('');
                          handleSelectBranch(b._id);
                        }}
                        className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-start justify-between gap-3 transition-all ${
                          !isAvailable
                            ? 'border-slate-200 bg-slate-50/70 text-slate-400 opacity-70 cursor-not-allowed'
                            : selectedBranchId === b._id
                              ? 'border-blue-600 bg-blue-50/40 text-blue-950 font-medium ring-1 ring-blue-600/20 shadow-xs cursor-pointer'
                              : 'border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50/50 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-start gap-3 flex-1 min-w-0">
                          <input
                            type="radio"
                            name="branchSelection"
                            value={b._id}
                            disabled={!isAvailable}
                            checked={selectedBranchId === b._id}
                            onChange={() => {
                              if (!isAvailable) return;
                              setAutoSwitchedNotice('');
                              handleSelectBranch(b._id);
                            }}
                            className="mt-1 text-blue-600 cursor-pointer disabled:cursor-not-allowed"
                          />
                          <div className="flex-1 text-xs space-y-1">
                            <div className="font-bold flex flex-wrap items-center gap-2">
                              <span>{b.name || b.branchName}</span>
                              {b.distanceKm !== null && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 flex items-center gap-1">
                                  <Navigation className="w-2.5 h-2.5 rotate-45" />
                                  {formatDistance(b.distanceKm)}
                                </span>
                              )}
                              {isAvailable ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200">
                                  Có sẵn hàng
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200">
                                  Hết hàng / Không đủ máy
                                </span>
                              )}
                            </div>

                            {!isAvailable && b.missingSkus?.length > 0 && (
                              <p className="text-[11px] text-rose-600 font-medium">
                                Thiếu: {b.missingSkus.join(', ')}
                              </p>
                            )}

                            {/* Full Address - Fully Visible */}
                            <div className="text-[11px] text-slate-600 flex items-start gap-1.5 leading-relaxed">
                              <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                              <span className="font-normal">{b.address}</span>
                            </div>

                            {b.phone && (
                              <div className="text-[11px] text-slate-400 flex items-center gap-1 pl-5">
                                <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>Hotline: {b.phone}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Map & Direction Actions */}
                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center pl-7 sm:pl-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMapBranch(b);
                            }}
                            className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 hover:text-blue-600 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                            title="Xem vị trí trên bản đồ"
                          >
                            <Compass className="w-3.5 h-3.5 text-blue-600" />
                            <span>Bản đồ</span>
                          </button>

                          <a
                            href={getGoogleMapsDirectionsUrl({
                              destLat: b.coords?.lat,
                              destLng: b.coords?.lng,
                              destAddress: b.address,
                              userLat: userCoords?.lat,
                              userLng: userCoords?.lng,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="p-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 transition-colors"
                            title="Mở chỉ đường Google Maps"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Thông tin người nhận */}
            <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
                <span className="w-6 h-6 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center">
                  2
                </span>
                <h2 className="text-base font-bold text-slate-900">
                  Thông tin người nhận
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    <span>Họ và tên người nhận <span className="text-red-500">*</span></span>
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ví dụ: Nguyễn Văn An"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>Số điện thoại <span className="text-red-500">*</span></span>
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Ví dụ: 0909123456"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Email nhận xác nhận đơn hàng <span className="text-slate-400 font-normal">(Tùy chọn)</span>
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Ví dụ: tenban@gmail.com (để nhận mã đơn & link tra cứu qua Email)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              {/* Địa chỉ giao hàng khi chọn Giao tận nơi */}
              {deliveryType === 'DELIVERY' && (
                <div className="space-y-3">
                  {savedAddresses.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700">
                          Chọn từ Sổ địa chỉ đã lưu:
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAddressIdx(null);
                            setAddress('');
                            setShippingCoords(null);
                          }}
                          className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                        >
                          + Nhập địa chỉ khác
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {savedAddresses.map((addr, idx) => {
                          const isPicked = selectedAddressIdx === idx;
                          return (
                            <button
                              key={`${addr.label || 'addr'}-${idx}`}
                              type="button"
                              onClick={() => {
                                setSelectedAddressIdx(idx);
                                if (addr.recipientName) setFullName(addr.recipientName);
                                if (addr.phone) setPhone(addr.phone);
                                if (addr.address) setAddress(addr.address);
                                if (typeof addr.lat === 'number' && typeof addr.lng === 'number') {
                                  setShippingCoords({ lat: addr.lat, lng: addr.lng });
                                } else {
                                  setShippingCoords(null);
                                }
                              }}
                              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                                isPicked
                                  ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600/20'
                                  : 'border-slate-200 hover:border-slate-300 bg-slate-50/40'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-[11px] font-bold text-slate-900">
                                  {addr.label || `Địa chỉ ${idx + 1}`}
                                </span>
                                {addr.isDefault && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    Mặc định
                                  </span>
                                )}
                              </div>
                              {(addr.recipientName || addr.phone) && (
                                <p className="text-[11px] text-slate-600 font-medium">
                                  {addr.recipientName || fullName} • {addr.phone || phone}
                                </p>
                              )}
                              <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                                {addr.address}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      <span>Địa chỉ nhận hàng chi tiết <span className="text-red-500">*</span></span>
                    </label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => {
                        setSelectedAddressIdx(null);
                        setShippingCoords(null);
                        setAddress(e.target.value);
                      }}
                      placeholder="Số nhà, tên đường, Phường/Xã, Quận/Huyện, Tỉnh/Thành phố"
                      required={deliveryType === 'DELIVERY'}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500 transition-colors"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  <span>Ghi chú đơn hàng (Tùy chọn)</span>
                </label>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  placeholder="Ví dụ: Giao giờ hành chính, gọi trước khi đến..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500 transition-colors resize-none"
                />
              </div>
            </div>

            {/* 3. Phương thức thanh toán */}
            <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
                <span className="w-6 h-6 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center">
                  3
                </span>
                <h2 className="text-base font-bold text-slate-900">
                  Phương thức thanh toán
                </h2>
              </div>

              <div className="space-y-3">
                {/* VNPAY QR */}
                <label
                  className={`p-4 rounded-2xl border flex items-start gap-3.5 cursor-pointer transition-all ${
                    paymentMethod === 'VNPAY'
                      ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="VNPAY"
                    checked={paymentMethod === 'VNPAY'}
                    onChange={() => setPaymentMethod('VNPAY')}
                    className="mt-1 text-blue-600 cursor-pointer"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center">
                        <CreditCard className="w-3.5 h-3.5" />
                      </div>
                      <span className="font-bold text-xs text-slate-900">
                        Cổng thanh toán điện tử VNPAY (QR / ATM / Visa)
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
                        Khuyên dùng
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Quét mã VNPAY QR bằng App Ngân hàng hoặc thanh toán bằng thẻ ATM nội địa, thẻ quốc tế an toàn tuyệt đối.
                    </p>
                  </div>
                </label>

                {/* Tiền mặt / COD */}
                <label
                  className={`p-4 rounded-2xl border flex items-start gap-3.5 cursor-pointer transition-all ${
                    paymentMethod === 'CASH'
                      ? 'border-blue-600 bg-blue-50/60 shadow-xs'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value="CASH"
                    checked={paymentMethod === 'CASH'}
                    onChange={() => setPaymentMethod('CASH')}
                    className="mt-1 text-blue-600 cursor-pointer"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                        <Banknote className="w-3.5 h-3.5" />
                      </div>
                      <span className="font-bold text-xs text-slate-900">
                        {deliveryType === 'CLICK_COLLECT'
                          ? 'Thanh toán tiền mặt trực tiếp tại quầy thu ngân'
                          : 'Thanh toán tiền mặt khi nhận hàng (COD)'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Kiểm tra thiết bị nguyên seal, đồng kiểm cùng nhân viên trước khi thanh toán.
                    </p>
                  </div>
                </label>
              </div>
            </div>
          </div>

          {/* CỘT PHẢI (5 CỘT): TÓM TẮT ĐƠN HÀNG */}
          <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-24">
            <div className="bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-5">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <h3 className="font-bold text-base text-slate-900">
                  Tóm tắt đơn hàng ({totalQuantity} sản phẩm)
                </h3>
                <Link
                  to="/cart"
                  className="text-xs font-bold text-blue-600 hover:text-blue-700"
                >
                  Sửa giỏ hàng
                </Link>
              </div>

              {/* Items List */}
              <div className="space-y-3.5 max-h-72 overflow-y-auto pr-1">
                {items.map((item) => (
                  <div
                    key={item.productSkuId}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-xl bg-slate-50 border border-slate-100 p-1 flex items-center justify-center shrink-0">
                        {item.image ? (
                          <img
                            src={item.image}
                            alt={item.productName}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <ShoppingBag className="w-5 h-5 text-slate-300" />
                        )}
                      </div>
                      <div>
                        <h4 className="font-bold text-slate-900 line-clamp-1 max-w-[200px]">
                          {item.productName}
                        </h4>
                        <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                          Số lượng: {item.quantity} × {formatPrice(item.price)}
                        </p>
                      </div>
                    </div>
                    <span className="font-bold text-slate-900 shrink-0">
                      {formatPrice(item.price * item.quantity)}
                    </span>
                  </div>
                ))}
              </div>

              <PromotionField {...promotion} checkoutDisabled={loading} />

              {/* Calculation Summary */}
              <div className="space-y-2.5 pt-4 border-t border-slate-100 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>Tạm tính:</span>
                  <span className="font-bold text-slate-900">{formatPrice(promotion.quote?.subtotal ?? totalAmount)}</span>
                </div>
                {promotion.quote?.discountAmount > 0 && <div className="flex justify-between">
                  <span>Ưu đãi</span>
                  <span className="font-semibold text-emerald-700">−{formatPrice(promotion.quote.discountAmount)}</span>
                </div>}
                <div className="flex justify-between">
                  <span>Phí giao hàng:</span>
                  <span className="font-bold text-emerald-600">Miễn phí toàn quốc</span>
                </div>
                <div className="flex justify-between">
                  <span>Bảo hành điện tử:</span>
                  <span className="font-bold text-blue-600">Kích hoạt theo Serial/IMEI</span>
                </div>
                <div className="pt-3 border-t border-slate-100 flex justify-between items-baseline">
                  <span className="text-sm font-bold text-slate-900">Tổng thanh toán:</span>
                  <span className="text-2xl font-black text-blue-600">
                    {formatPrice(checkoutTotal)}
                  </span>
                </div>
                {estimatedLoyaltyPoints > 0 && (
                  <div className="flex items-center justify-between rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
                    <span className="font-semibold">Điểm thưởng TechOne dự kiến:</span>
                    <span className="font-bold">+{estimatedLoyaltyPoints.toLocaleString('vi-VN')} điểm</span>
                  </div>
                )}
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={loading || promotion.loading || Boolean(promotion.couponCode && promotion.error)}
                className="w-full py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm uppercase tracking-wider transition-all cursor-pointer shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang xử lý đơn hàng...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {paymentMethod === 'VNPAY'
                        ? 'THANH TOÁN QUA VNPAY'
                        : 'XÁC NHẬN ĐẶT HÀNG (COD)'}
                    </span>
                  </>
                )}
              </button>

              {/* Trust Badges */}
              <div className="space-y-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>100% Sản phẩm chính hãng - Quản lý Serial/IMEI khép kín</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-blue-500 shrink-0" />
                  <span>Hỗ trợ 1 đổi 1 trong 30 ngày nếu phát sinh lỗi kỹ thuật</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>
      <BranchMapModal
        isOpen={Boolean(activeMapBranch)}
        branch={activeMapBranch}
        userCoords={userCoords}
        onClose={() => setActiveMapBranch(null)}
        onSelectBranch={(branch) => handleSelectBranch(branch._id)}
      />
    </div>
  );
};

export default CheckoutPage;
