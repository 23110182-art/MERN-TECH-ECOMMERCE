import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';
import { Plus, X } from 'lucide-react';
import { 
  createOrderTab,
  switchOrderTab,
  closeOrderTab,
  loadPickupOrderAsTab,
  loadExchangeOrderAsTab,
  setReturnItemQty,
  setReturnItemCondition,
  toggleReturnSerial,
  addItem, 
  removeItem, 
  updateQuantity, 
  assignSerials, 
  removeSerial, 
  switchItemSku,
  clearCart, 
  setDiscount, 
  setCustomerPaid, 
  setPaymentMethod, 
  setCustomerInfo,
  selectPosCart,
  selectPosOrders,
  selectActiveOrderId,
  selectPosCartTotals,
  selectMissingSerialsCount
} from '../../store/slices/posCartSlice';
import usePosAudio from '../../features/pos/hooks/usePosAudio';
import useBarcodeScanner from '../../features/pos/hooks/useBarcodeScanner';
import posService from '../../features/pos/services/posService';
import { orderService } from '../../features/orders/services/orderService';
import { branchService } from '../../features/branches/services/branchService';

import PosHeader from '../../features/pos/components/PosHeader';
import PosBarcodeBar from '../../features/pos/components/PosBarcodeBar';
import PosProductCatalog from '../../features/pos/components/PosProductCatalog';
import PosCartTable from '../../features/pos/components/PosCartTable';
import PosCheckoutPanel from '../../features/pos/components/PosCheckoutPanel';
import SerialAssignmentModal from '../../features/pos/components/SerialAssignmentModal';
import InvoiceK80Modal from '../../features/pos/components/InvoiceK80Modal';
import ShiftControlModal from '../../features/pos/components/ShiftControlModal';
import ProductSpecModal from '../../features/pos/components/ProductSpecModal';
import PosVariantPickerModal from '../../features/pos/components/PosVariantPickerModal';
import PosPickupOrdersModal from '../../features/pos/components/PosPickupOrdersModal';
import PosReturnOrdersModal from '../../features/pos/components/PosReturnOrdersModal';
import CrossSellStrip from '../../features/pos/components/CrossSellStrip';
import posShiftService from '../../features/pos/services/posShiftService';
import { toPosCheckoutPayload } from '../../features/orders/services/orderAdapter';
import { usePromotionQuote } from '../../features/promotions/hooks/usePromotionQuote.js';
import PromotionField from '../../features/promotions/components/PromotionField.jsx';

export const PosPage = () => {
  const dispatch = useDispatch();
  const [searchParams, setSearchParams] = useSearchParams();
  const authUser = useSelector((state) => state.auth?.user);
  const isSuperAdmin = authUser?.role === 'SUPER_ADMIN';

  const userBranchId =
    typeof authUser?.branchId === 'object'
      ? authUser?.branchId?._id || ''
      : authUser?.branchId || '';

  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState(() => {
    if (!isSuperAdmin && userBranchId) return userBranchId;
    return localStorage.getItem('techone_selected_branch') || userBranchId || '';
  });

  const activeBranchId = isSuperAdmin ? selectedBranchId : userBranchId;

  const cart = useSelector(selectPosCart);
  const orders = useSelector(selectPosOrders);
  const activeOrderId = useSelector(selectActiveOrderId);
  const totals = useSelector(selectPosCartTotals);
  const missingSerialCount = useSelector(selectMissingSerialsCount);
  const supportsPromotions = !cart.sourceOrderId && cart.tabMode !== 'EXCHANGE_RETURN';
  const promotion = usePromotionQuote({
    items: cart.items,
    branchId: activeBranchId,
    channel: 'POS',
    phone: cart.customerInfo?.phone,
    enabled: supportsPromotions,
    contextKey: activeOrderId
  });
  const promoConflict = supportsPromotions && totals.discount > 0 && Boolean(promotion.quote?.applied);
  const payable = supportsPromotions && promotion.quote
    ? Math.max(0, promotion.quote.totalAmount - totals.discount)
    : totals.total;
  const payableNow = supportsPromotions ? payable : totals.amountDue;
  const changeDue = totals.customerPaid > 0 && payableNow > 0 ? totals.customerPaid - payableNow : 0;

  const { playSuccessBeep, playErrorBeep } = usePosAudio();

  // Local state
  const [products, setProducts] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('TẤT CẢ');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanNotification, setScanNotification] = useState(null);
  const [currentShift, setCurrentShift] = useState(null);
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [isPickupModalOpen, setIsPickupModalOpen] = useState(false);
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [variantPickerProduct, setVariantPickerProduct] = useState(null);

  const activeBranch = useMemo(
    () => branches.find((b) => String(b._id) === String(activeBranchId)) || null,
    [branches, activeBranchId]
  );

  const productVariantsMap = useMemo(() => {
    const map = {};
    products.forEach((p) => {
      const pid = String(p._id || '');
      if (!pid) return;
      if (!map[pid]) map[pid] = [];
      map[pid].push(p);
    });
    return map;
  }, [products]);

  // Load current shift on mount and branch change
  const reloadShift = useCallback(async () => {
    try {
      const shift = await posShiftService.getCurrentShift();
      setCurrentShift(shift || null);
    } catch {
      setCurrentShift(null);
    }
  }, []);

  useEffect(() => {
    reloadShift();
  }, [reloadShift, activeBranchId]);

  // Fetch branches on mount
  useEffect(() => {
    let ignore = false;
    const fetcher = branchService.getBranches || branchService.getAllBranches;
    fetcher().then((list) => {
      if (!ignore && Array.isArray(list) && list.length > 0) {
        setBranches(list);
        if (isSuperAdmin) {
          const savedBranch = localStorage.getItem('techone_selected_branch');
          const validBranch = list.some((b) => String(b._id) === String(savedBranch));
          if (!validBranch) {
            // Default to Flagship Q1 or HQ
            const q1Branch = list.find((b) => b.branchCode === 'BR-Q1');
            const hqBranch = list.find((b) => b.branchCode === 'BR-HQ' || b.isHeadquarter);
            const defaultId = q1Branch?._id || hqBranch?._id || list[0]._id;
            setSelectedBranchId(String(defaultId));
            localStorage.setItem('techone_selected_branch', String(defaultId));
          }
        }
      }
    }).catch(() => {});

    return () => {
      ignore = true;
    };
  }, [isSuperAdmin]);

  // Handle branch switch for Super Admin
  const handleSelectBranch = (newBranchId) => {
    if (cart.items.length > 0) {
      const confirmChange = window.confirm(
        'Đổi chi nhánh quầy thu ngân sẽ làm mới giỏ hàng hiện tại. Bạn có chắc chắn muốn tiếp tục?'
      );
      if (!confirmChange) return;
    }
    dispatch(clearCart());
    setSelectedBranchId(newBranchId);
    localStorage.setItem('techone_selected_branch', newBranchId);
  };

  const loadPosCatalog = useCallback(
    async (opts = {}) => {
      const branchIdToLoad = opts.branchId !== undefined ? opts.branchId : activeBranchId;
      setIsSearching(true);
      try {
        const data = await posService.searchProducts({
          keyword: opts.keyword !== undefined ? opts.keyword : searchKeyword,
          category: opts.category !== undefined ? opts.category : selectedCategory,
          branchId: branchIdToLoad
        });
        setProducts(Array.isArray(data) ? data : []);
      } catch {
        setProducts([]);
      } finally {
        setIsSearching(false);
      }
    },
    [activeBranchId, searchKeyword, selectedCategory]
  );

  useEffect(() => {
    if (activeBranchId) {
      loadPosCatalog({ keyword: '', category: 'TẤT CẢ' });
    }
  }, [activeBranchId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Modals state
  const [activeSerialModalItem, setActiveSerialModalItem] = useState(null);
  const [completedOrder, setCompletedOrder] = useState(null);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [specProduct, setSpecProduct] = useState(null);
  const [crossSellTrigger, setCrossSellTrigger] = useState(null);

  const cartItems = cart.items;
  const crossSellSuggestions = useMemo(() => {
    if (!crossSellTrigger || !cartItems.length) return [];
    const cartSkuSet = new Set(cartItems.map((item) => String(item.productSkuId || item._id)));
    const accessoryPattern = /(phụ kiện|phu kien|âm thanh|am thanh|tai nghe|loa|gear|chuột|chuot|bàn phím|ban phim|sạc|sac|cáp|cap|ốp|op|cường lực|cuong luc)/i;
    return products
      .filter((p) => {
        const skuKey = String(p.skuId || p._id);
        if (skuKey === crossSellTrigger.skuId || cartSkuSet.has(skuKey)) return false;
        if (Number(p.stock ?? 0) <= 0) return false;
        return accessoryPattern.test(`${p.category || ''} ${p.categorySlug || ''} ${p.name || ''}`);
      })
      .slice(0, 4);
  }, [crossSellTrigger, products, cartItems]);

  // Refs for hotkeys
  const barcodeInputRef = useRef(null);
  const customerInputRef = useRef(null);
  const discountInputRef = useRef(null);

  // Search products when category changes
  const handleCategorySelect = async (category) => {
    setSelectedCategory(category);
    await loadPosCatalog({ category });
  };

  const handleSearchFilter = async (keyword) => {
    setSearchKeyword(keyword);
    await loadPosCatalog({ keyword });
  };

  // Handle barcode scanned from camera, hardware barcode scanner, or manual search submit
  const handleBarcodeScan = useCallback(async (barcode) => {
    setIsScanning(true);
    try {
      const result = await posService.scanBarcode(barcode, activeBranchId);
      playSuccessBeep();

      if (result.type === 'SERIAL') {
        // Quét đúng mã Serial/IMEI của máy
        dispatch(addItem(result.product));
        dispatch(assignSerials({
          productSkuId: result.product.productSkuId,
          serials: [result.serialNumber]
        }));
        setScanNotification({
          type: 'success',
          message: `Đã thêm & gán mã Serial [${result.serialNumber}] cho sản phẩm ${result.product.name}`
        });
      } else {
        // Quét mã vạch sản phẩm / SKU Barcode
        dispatch(addItem(result.product));
        setScanNotification({
          type: 'success',
          message: `Đã thêm sản phẩm [${result.product.name}] vào giỏ`
        });
      }
    } catch (err) {
      playErrorBeep();
      setScanNotification({
        type: 'error',
        message: err.message || `Mã vạch [${barcode}] không hợp lệ!`
      });
    } finally {
      setIsScanning(false);
      setTimeout(() => setScanNotification(null), 4000);
      barcodeInputRef.current?.focus();
    }
  }, [dispatch, playErrorBeep, playSuccessBeep, activeBranchId]);

  const addSingleSkuToCart = (product) => {
    const skuId = String(product.skuId || product._id);
    const prodId = String(product._id);
    dispatch(addItem({
      _id: prodId,
      productId: prodId,
      productSkuId: skuId,
      sku: product.sku,
      barcode: product.barcode,
      baseName: product.baseName || product.name,
      name: product.name,
      optionLabel: product.optionLabel || '',
      optionValues: Array.isArray(product.optionValues) ? product.optionValues : [],
      brand: product.brand || '',
      category: product.category || '',
      unit: product.unit || 'Cái',
      attributes: Array.isArray(product.attributes) ? product.attributes : [],
      price: product.price,
      image: product.image,
      hasSerial: product.hasSerial,
      availableSerials: Array.isArray(product.availableSerials) ? product.availableSerials : []
    }));
    playSuccessBeep();
    const mainDevicePattern = /(điện thoại|dien thoai|iphone|android|smartphone|laptop|macbook|tablet|ipad|màn hình|man hinh)/i;
    if (mainDevicePattern.test(`${product.category || ''} ${product.categorySlug || ''} ${product.name || ''}`)) {
      setCrossSellTrigger({ skuId, name: product.name });
    }
  };

  // Handle clicking product in catalog (mở modal chọn biến thể nếu có > 1 SKU)
  const handleSelectProduct = (product) => {
    if (Array.isArray(product.variants) && product.variants.length > 1) {
      setVariantPickerProduct(product);
      return;
    }
    addSingleSkuToCart(product);
  };

  const enrichOrderItemsFromCatalog = useCallback((ordItems = [], catalogProducts = products) => {
    const findCatalogVariant = (productId, productSkuId) => {
      const cleanProdId = String(productId?._id || productId || '');
      const cleanSkuId = String(productSkuId?._id || productSkuId || '');
      for (const p of catalogProducts) {
        if (String(p.skuId || p._id) === cleanSkuId) return p;
        if (Array.isArray(p.variants)) {
          const v = p.variants.find((vr) => String(vr.skuId || vr._id) === cleanSkuId);
          if (v) return { ...p, ...v, variants: p.variants };
        }
      }
      return catalogProducts.find((p) => String(p._id) === cleanProdId) || null;
    };

    return (ordItems || []).map((it) => {
      const cleanProdId = String(it.productId?._id || it.productId || '');
      const cleanSkuId = String(it.productSkuId?._id || it.productSkuId || '');
      const matched = findCatalogVariant(cleanProdId, cleanSkuId);
      return {
        productId: cleanProdId,
        productSkuId: cleanSkuId,
        baseName: matched?.baseName || matched?.name || it.productName || 'Sản phẩm',
        name: matched?.name || it.productName || 'Sản phẩm',
        sku: matched?.sku || it.sku || '',
        optionLabel: matched?.optionLabel || '',
        optionValues: Array.isArray(matched?.optionValues) ? matched.optionValues : [],
        brand: matched?.brand || '',
        category: matched?.category || '',
        unit: matched?.unit || 'Cái',
        attributes: Array.isArray(matched?.attributes) ? matched.attributes : [],
        price: Number(it.unitPrice ?? matched?.price ?? 0),
        quantity: Number(it.quantity || 1),
        image: matched?.image || '',
        hasSerial: Boolean(matched?.hasSerial ?? matched?.trackSerial),
        serialsAssigned: Array.isArray(it.serialsAssigned) ? it.serialsAssigned : [],
        availableSerials: Array.isArray(matched?.availableSerials) ? matched.availableSerials : [],
        availableStock: matched?.stock ?? matched?.availableStock ?? 999,
        variants: matched?.variants || [],
        specs: matched?.specs || []
      };
    });
  }, [products]);

  useEffect(() => {
    const pickupOrderId = searchParams.get('pickupOrderId');
    const exchangeOrderId = searchParams.get('exchangeOrderId');
    if (!pickupOrderId && !exchangeOrderId) return;
    if (pickupOrderId && products.length === 0) return;

    let ignore = false;
    const targetId = pickupOrderId || exchangeOrderId;
    orderService
      .getOrderById(targetId)
      .then((ord) => {
        if (ignore || !ord?._id) return;
        if (pickupOrderId) {
          if (ord.paymentMethod === 'VNPAY' && ord.paymentStatus !== 'PAID') {
            setScanNotification({ type: 'error', message: 'Đơn đang chờ xác nhận VNPay. Hãy kiểm tra lại thanh toán trước khi bàn giao.' });
            setSearchParams({}, { replace: true });
            return;
          }
          const enrichedItems = enrichOrderItemsFromCatalog(ord.items, products);
          dispatch(loadPickupOrderAsTab({ order: ord, enrichedItems }));
          setScanNotification({
            type: 'success',
            message: `Đã mở đơn Click & Collect ${ord.orderCode} vào Tab POS!`
          });
        } else {
          dispatch(loadExchangeOrderAsTab({ order: ord }));
          setScanNotification({
            type: 'success',
            message: `Đã mở Tab Đổi / Trả cho đơn ${ord.orderCode}!`
          });
        }
        playSuccessBeep();
        setSearchParams({}, { replace: true });
      })
      .catch((err) => {
        if (ignore) return;
        playErrorBeep();
        setScanNotification({
          type: 'error',
          message: err.response?.data?.message || err.message || 'Không thể nạp đơn hàng lên Tab POS.'
        });
        setSearchParams({}, { replace: true });
      });

    return () => {
      ignore = true;
    };
  }, [searchParams, products, dispatch, enrichOrderItemsFromCatalog, playSuccessBeep, playErrorBeep, setSearchParams]);

  // Perform POS Checkout
  const handleCheckout = async () => {
    const isExchangeTab = cart.tabMode === 'EXCHANGE_RETURN';
    const selectedReturnItems = (cart.returnItems || []).filter((it) => Number(it.returnQty || 0) > 0);

    if (isExchangeTab) {
      if (selectedReturnItems.length === 0 || missingSerialCount > 0) return;
      const missingReturnSerial = selectedReturnItems.find(
        (it) => Array.isArray(it.availableReturnSerials) && it.availableReturnSerials.length > 0 && it.serialsReturned.length !== it.returnQty
      );
      if (missingReturnSerial) {
        playErrorBeep();
        setScanNotification({
          type: 'error',
          message: `Vui lòng chọn đủ ${missingReturnSerial.returnQty} mã Serial trả lại cho ${missingReturnSerial.productName}!`
        });
        return;
      }
    } else if (cart.items.length === 0 || missingSerialCount > 0) {
      return;
    }

    if (!currentShift) {
      playErrorBeep();
      setScanNotification({
        type: 'error',
        message: 'Vui lòng mở ca bán hàng trước khi thực hiện thanh toán tại quầy!'
      });
      setIsShiftModalOpen(true);
      return;
    }

    if (!activeBranchId) {
      playErrorBeep();
      setScanNotification({
        type: 'error',
        message: 'Vui lòng chọn chi nhánh thực hiện đơn hàng POS trước khi thanh toán!'
      });
      return;
    }

    if (supportsPromotions && (promotion.loading || (promotion.couponCode && promotion.error) || promoConflict)) {
      setScanNotification({ type: 'error', message: promoConflict ? 'Hãy bỏ chiết khấu nhập tay để dùng ưu đãi.' : promotion.error || 'Đang kiểm tra ưu đãi.' });
      return;
    }
    setIsCheckingOut(true);
    try {
      const payload = toPosCheckoutPayload(cart, activeBranchId);
      if (supportsPromotions && promotion.couponCode) payload.couponCode = promotion.couponCode;
      if (supportsPromotions) payload.expectedTotal = payable;

      if (isExchangeTab) {
        const res = await orderService.posExchangeOrder(cart.sourceOrderId, {
          returnItems: selectedReturnItems.map((it) => ({
            orderItemId: it.orderItemId || undefined,
            productSkuId: it.productSkuId,
            quantity: it.returnQty,
            condition: it.condition || 'GOOD',
            serialsReturned: it.serialsReturned || []
          })),
          newItems: payload.items || [],
          paymentMethod: cart.paymentMethod,
          reason: 'Đổi / Trả hàng trực tiếp tại quầy POS'
        });
        playSuccessBeep();
        if (res?.approvalPending) {
          setScanNotification({
            type: 'success',
            message: `Số tiền hoàn vượt ngưỡng 5.000.000 ₫ — đã gửi yêu cầu ${res?.request?.requestCode || ''} chờ Quản lý chi nhánh duyệt!`
          });
          if (orders.length > 1) {
            dispatch(closeOrderTab(activeOrderId));
          } else {
            dispatch(clearCart());
          }
          return;
        }
        const codeLabel = res?.newOrder?.orderCode || res?.returnRecord?.returnCode || res?.originalOrder?.orderCode;
        setCompletedOrder({
          tabMode: 'EXCHANGE_RETURN',
          orderCode: codeLabel,
          originalOrderCode: res?.originalOrder?.orderCode || '',
          returnCode: res?.returnRecord?.returnCode || '',
          newOrderCode: res?.newOrder?.orderCode || '',
          returnItems: selectedReturnItems,
          returnCredit: totals.returnCredit,
          createdAt: new Date().toISOString(),
          items: cart.items,
          subtotal: totals.subtotal,
          discount: totals.discount,
          tax: totals.tax,
          total: totals.total,
          prepaidAmount: totals.returnCredit,
          amountDue: totals.amountDue,
          customerPaid: totals.customerPaid,
          change: totals.change,
          paymentMethod: cart.paymentMethod,
          customerInfo: cart.customerInfo
        });
        setScanNotification({
          type: 'success',
          message: `Đã xử lý Đổi / Trả đơn ${res?.originalOrder?.orderCode || ''} thành công!`
        });
        loadPosCatalog();
        reloadShift();
        return;
      }

      const res = cart.sourceOrderId
        ? await orderService.completeOrder(cart.sourceOrderId, {
            items: payload.items,
            paymentMethod: cart.paymentMethod
          })
        : await posService.checkoutPos(payload);
      playSuccessBeep();

      const resolvedOrderCode = res?.orderCode || res?.data?.orderCode;
      const actualTotal = res?.totalAmount ?? payable;
      const actualDue = actualTotal - totals.prepaidAmount;
      setCompletedOrder({
        orderCode: resolvedOrderCode,
        createdAt: res?.completedAt || res?.createdAt || res?.data?.completedAt || res?.data?.createdAt || new Date().toISOString(),
        items: cart.items,
        subtotal: totals.subtotal,
        discount: res?.discountAmount ?? totals.discount,
        tax: totals.tax,
        total: actualTotal,
        prepaidAmount: totals.prepaidAmount,
        amountDue: actualDue,
        customerPaid: totals.customerPaid,
        change: totals.customerPaid > 0 && actualDue > 0 ? totals.customerPaid - actualDue : 0,
        paymentMethod: cart.paymentMethod,
        customerInfo: cart.customerInfo
      });

      if (cart.sourceOrderId) {
        setScanNotification({
          type: 'success',
          message: `Đã bàn giao đơn Click & Collect ${resolvedOrderCode || ''} thành công!`
        });
      }

      // Tải lại danh mục tồn kho & Serial khả dụng sau khi thanh toán thành công
      loadPosCatalog();
      reloadShift();
      promotion.setCouponCode('');
    } catch (err) {
      if (supportsPromotions && [409, 400].includes(err.statusCode || err.response?.status)) promotion.refreshQuote();
      playErrorBeep();
      setScanNotification({
        type: 'error',
        message: err.message || 'Thanh toán đơn hàng thất bại!'
      });
    } finally {
      setIsCheckingOut(false);
    }
  };

  // Reset or close completed tab to create/resume order
  const handleNewOrder = () => {
    if (orders.length > 1) {
      dispatch(closeOrderTab(activeOrderId));
    } else {
      dispatch(clearCart());
    }
    setCompletedOrder(null);
    barcodeInputRef.current?.focus();
  };

  // Register hotkeys with useBarcodeScanner hook
  useBarcodeScanner({
    onScan: handleBarcodeScan,
    onF2: () => barcodeInputRef.current?.focus(),
    onF4: () => customerInputRef.current?.click(),
    onF8: () => discountInputRef.current?.focus(),
    onF9: handleCheckout,
    onEscape: () => {
      setActiveSerialModalItem(null);
      if (completedOrder) handleNewOrder();
    }
  });

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 overflow-hidden font-sans select-none text-slate-100">
      {/* Top POS Header */}
      <PosHeader
        activeCartCount={cart.items.reduce((s, i) => s + i.quantity, 0)}
        branches={branches}
        selectedBranchId={activeBranchId}
        onSelectBranch={handleSelectBranch}
        isSuperAdmin={isSuperAdmin}
        currentShift={currentShift}
        onOpenShiftModal={() => setIsShiftModalOpen(true)}
        onOpenPickupModal={() => setIsPickupModalOpen(true)}
        onOpenReturnModal={() => setIsReturnModalOpen(true)}
      />

      {/* Main Split Screen Workspace: Left (Catalog/Scan 60%) + Right (Cart/Checkout 40%) */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* LEFT COLUMN: Barcode Search & Fast Product Catalog (60%) */}
        <div className="flex-1 flex flex-col min-w-0 border-r border-slate-800 bg-slate-950">
          <PosBarcodeBar
            inputRef={barcodeInputRef}
            onScan={handleBarcodeScan}
            onSearch={handleSearchFilter}
            selectedCategory={selectedCategory}
            onSelectCategory={handleCategorySelect}
            isScanning={isScanning}
          />

          {/* Alert Notification Toast */}
          {scanNotification && (
            <div
              className={`mx-3 mt-2 p-2.5 rounded-xl text-xs font-semibold flex items-center justify-between animate-in slide-in-from-top-2 duration-200 ${
                scanNotification.type === 'success'
                  ? 'bg-emerald-950/80 border border-emerald-500/50 text-emerald-300'
                  : 'bg-rose-950/80 border border-rose-500/50 text-rose-300'
              }`}
            >
              <span>{scanNotification.message}</span>
              <button
                onClick={() => setScanNotification(null)}
                className="opacity-70 hover:opacity-100 ml-2 cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* Cross-sell accessory suggestion strip */}
          <CrossSellStrip
            suggestions={crossSellSuggestions}
            triggerProductName={crossSellTrigger?.name || ''}
            onAddAccessory={handleSelectProduct}
            onDismiss={() => setCrossSellTrigger(null)}
          />

          {/* Product Catalog Grid */}
          <div className="flex-1 overflow-y-auto">
            <PosProductCatalog
              products={products}
              onSelectProduct={handleSelectProduct}
              onViewSpec={(p) => setSpecProduct(p)}
              loading={isSearching}
            />
          </div>
        </div>

        {/* RIGHT COLUMN: Multi-Order Tabs + Cart Items Table & Checkout Panel */}
        <div className="w-full lg:w-[680px] xl:w-[760px] 2xl:w-[840px] flex flex-col bg-slate-900 shrink-0 min-h-0">
          {/* Multi-Order Hold/Switch Tab Bar */}
          <div className="px-2.5 py-1.5 bg-slate-950 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0">
            {orders.map((ord) => {
              const isActive = ord.id === activeOrderId;
              const qtySum = (ord.items || []).reduce((s, it) => s + Number(it.quantity || 1), 0);
              const tabTitle = ord.customerInfo?.fullName
                ? `${ord.label} • ${ord.customerInfo.fullName}`
                : ord.label;

              return (
                <div
                  key={ord.id}
                  onClick={() => dispatch(switchOrderTab(ord.id))}
                  className={`group flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer shrink-0 border ${
                    isActive
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300 shadow-sm'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  <span className="max-w-[130px] truncate">{tabTitle}</span>
                  {qtySum > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                        isActive ? 'bg-blue-500 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {qtySum}
                    </span>
                  )}
                  {(orders.length > 1 || qtySum > 0) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (
                          qtySum > 0 &&
                          !window.confirm(`Đóng ${ord.label} (${qtySum} sản phẩm chưa thanh toán)?`)
                        ) {
                          return;
                        }
                        dispatch(closeOrderTab(ord.id));
                      }}
                      title="Đóng đơn này"
                      className="p-0.5 rounded hover:bg-rose-500/20 hover:text-rose-400 opacity-70 group-hover:opacity-100 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              disabled={orders.length >= 5}
              onClick={() => dispatch(createOrderTab())}
              title={orders.length >= 5 ? 'Tối đa 5 đơn hàng song song' : 'Mở thêm tab đơn hàng mới'}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 border border-dashed border-slate-700 text-cyan-400 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Đơn mới</span>
            </button>
          </div>

          <div className="flex-1 flex flex-col md:flex-row min-h-0 min-w-0 overflow-hidden">
          {/* Cart Table (md:flex-1) */}
          <div className="flex-1 flex flex-col border-b md:border-b-0 md:border-r border-slate-800 min-h-0 min-w-0 overflow-hidden">
            <PosCartTable
              items={cart.items}
              tabMode={cart.tabMode}
              returnItems={cart.returnItems}
              productVariantsMap={productVariantsMap}
              onUpdateQuantity={(skuId, qty) => dispatch(updateQuantity({ productSkuId: skuId, quantity: qty }))}
              onRemoveItem={(skuId) => dispatch(removeItem(skuId))}
              onClearCart={() => dispatch(clearCart())}
              onOpenSerialModal={(item) => setActiveSerialModalItem(item)}
              onRemoveSerial={(skuId, sn) => dispatch(removeSerial({ productSkuId: skuId, serialNumber: sn }))}
              onSetReturnQty={(payload) => dispatch(setReturnItemQty(payload))}
              onSetReturnCondition={(payload) => dispatch(setReturnItemCondition(payload))}
              onToggleReturnSerial={(payload) => dispatch(toggleReturnSerial(payload))}
              onSwitchSku={(oldSkuId, nextVariant) => {
                dispatch(
                  switchItemSku({
                    oldSkuId,
                    newSkuItem: {
                      productSkuId: nextVariant.skuId,
                      sku: nextVariant.sku,
                      name: nextVariant.name,
                      optionLabel: nextVariant.optionLabel || '',
                      optionValues: Array.isArray(nextVariant.optionValues) ? nextVariant.optionValues : [],
                      price: nextVariant.price,
                      hasSerial: nextVariant.hasSerial,
                      image: nextVariant.image,
                      availableSerials: Array.isArray(nextVariant.availableSerials) ? nextVariant.availableSerials : []
                    }
                  })
                );
                playSuccessBeep();
              }}
            />
          </div>

          {/* Checkout Panel (w-full md:w-80 lg:w-88) */}
          <PosCheckoutPanel
            promotionField={supportsPromotions && <div className="space-y-2">
              <PromotionField key={activeOrderId} {...promotion} dark checkoutDisabled={isCheckingOut} />
              {promoConflict && <p role="alert" className="text-sm text-amber-300">Hãy bỏ chiết khấu nhập tay để dùng ưu đãi đang áp dụng.</p>}
            </div>}
            customerInfo={cart.customerInfo}
            onUpdateCustomer={(info) => dispatch(setCustomerInfo(info))}
            subtotal={totals.subtotal}
            discount={totals.discount}
            isDiscountLocked={Boolean(cart.sourceOrderId)}
            tax={totals.tax}
            total={payable}
            prepaidAmount={totals.prepaidAmount}
            returnCredit={totals.returnCredit}
            tabMode={cart.tabMode}
            hasReturnSelected={(cart.returnItems || []).some((it) => Number(it.returnQty || 0) > 0)}
            amountDue={payableNow}
            customerPaid={totals.customerPaid}
            change={changeDue}
            onUpdateDiscount={(d) => dispatch(setDiscount(d))}
            onUpdateCustomerPaid={(p) => dispatch(setCustomerPaid(p))}
            paymentMethod={cart.paymentMethod}
            onSelectPaymentMethod={(m) => dispatch(setPaymentMethod(m))}
            onCheckout={handleCheckout}
            isProcessing={isCheckingOut}
            missingSerialCount={missingSerialCount}
            itemCount={cart.items.length}
            branchBankInfo={activeBranch?.bankInfo}
            currentShift={currentShift}
            onOpenShiftModal={() => setIsShiftModalOpen(true)}
            customerInputRef={customerInputRef}
            discountInputRef={discountInputRef}
          />
          </div>
        </div>
      </div>

      {/* Serial Assignment Modal */}
      <SerialAssignmentModal
        isOpen={Boolean(activeSerialModalItem)}
        onClose={() => setActiveSerialModalItem(null)}
        item={activeSerialModalItem}
        branchId={activeBranchId}
        onSaveSerials={(skuId, serials) => {
          dispatch(assignSerials({ productSkuId: skuId, serials }));
          playSuccessBeep();
          setScanNotification({
            type: 'success',
            message: `Đã gán thành công ${serials.length} mã Serial cho sản phẩm ${activeSerialModalItem?.name || ''}`
          });
          setTimeout(() => setScanNotification(null), 3500);
        }}
      />

      {/* K80 Thermal Invoice Modal */}
      <InvoiceK80Modal
        isOpen={Boolean(completedOrder)}
        onClose={() => setCompletedOrder(null)}
        orderData={completedOrder}
        onNewOrder={handleNewOrder}
      />

      {/* POS Cash Drawer Shift Management Modal */}
      <ShiftControlModal
        isOpen={isShiftModalOpen}
        onClose={() => setIsShiftModalOpen(false)}
        currentShift={currentShift}
        onShiftUpdated={(updated) => {
          setCurrentShift(updated);
          reloadShift();
        }}
        branchName={branches.find((b) => String(b._id) === String(activeBranchId))?.name || 'Showroom'}
      />

      {/* Quick Product Spec Sheet Modal */}
      <ProductSpecModal
        isOpen={Boolean(specProduct)}
        onClose={() => setSpecProduct(null)}
        product={specProduct}
        onAddToCart={(p) => {
          handleSelectProduct(p);
          setSpecProduct(null);
        }}
      />

      {/* Variant Picker Modal (chọn SKU cho sản phẩm nhiều biến thể) */}
      <PosVariantPickerModal
        isOpen={Boolean(variantPickerProduct)}
        onClose={() => setVariantPickerProduct(null)}
        groupedProduct={variantPickerProduct}
        onSelectVariant={(variant) => addSingleSkuToCart(variant)}
      />

      {/* Click & Collect Pickup Counter Modal */}
      <PosPickupOrdersModal
        isOpen={isPickupModalOpen}
        onClose={() => setIsPickupModalOpen(false)}
        branchId={activeBranchId}
        onSelectOrderToTab={(ord) => {
          const enrichedItems = enrichOrderItemsFromCatalog(ord.items, products);
          dispatch(loadPickupOrderAsTab({ order: ord, enrichedItems }));
          setIsPickupModalOpen(false);
          playSuccessBeep();
          setScanNotification({
            type: 'success',
            message: `Đã mở đơn Click & Collect ${ord.orderCode} vào Tab POS! Bạn có thể gán Serial hoặc thêm/đổi sản phẩm.`
          });
          setTimeout(() => setScanNotification(null), 4000);
        }}
      />

      {/* Return / Exchange Orders Selector Modal */}
      <PosReturnOrdersModal
        isOpen={isReturnModalOpen}
        onClose={() => setIsReturnModalOpen(false)}
        branchId={activeBranchId}
        onSelectOrderToTab={(ord) => {
          dispatch(loadExchangeOrderAsTab({ order: ord }));
          setIsReturnModalOpen(false);
          playSuccessBeep();
          setScanNotification({
            type: 'success',
            message: `Đã mở Tab Đổi / Trả cho đơn ${ord.orderCode}! Chọn sản phẩm trả và thêm máy mới nếu khách đổi.`
          });
          setTimeout(() => setScanNotification(null), 4000);
        }}
      />
    </div>
  );
};

export default PosPage;
