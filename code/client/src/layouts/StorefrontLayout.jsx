import { useState, useEffect, useRef, useMemo } from 'react';
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import {
  Search,
  MapPin,
  ShieldCheck,
  User,
  ShoppingBag,
  Truck,
  RotateCcw,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  Scale,
  LogOut,
  Package,
  LayoutDashboard,
  ArrowRight,
  Compass,
  Navigation
} from 'lucide-react';
import { logout } from '../store/slices/authSlice.js';
import { clearCart, setCartItems } from '../store/slices/cartSlice.js';
import { cartService } from '../features/cart/services/cartService.js';
import axiosClient from '../services/axiosClient.js';
import branchService from '../features/branches/services/branchService.js';
import useUserLocation from '../features/branches/hooks/useUserLocation.js';
import BranchMapModal from '../features/branches/components/BranchMapModal.jsx';
import {
  extractBranchCoordinates,
  calculateDistanceKm,
  formatDistance,
  getGoogleMapsDirectionsUrl
} from '../features/branches/utils/geoUtils.js';
import categoryService from '../features/categories/services/categoryService.js';
import productService from '../features/products/services/productService.js';
import ErrorBoundary from '../components/common/ErrorBoundary.jsx';
import { getSelectedBranchId, saveSelectedBranch } from '../utils/selectedBranch.js';

export const StorefrontLayout = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const totalCartQuantity = useSelector((state) => state.cart.totalQuantity);
  const cartItems = useSelector((state) => state.cart.items);
  const compareCount = useSelector((state) => state.compare.products.length);
  const authUser = useSelector((state) => state.auth?.user);
  const isAuthenticated = useSelector((state) => state.auth?.isAuthenticated);

  const [branches, setBranches] = useState([]);
  const [selectedBranch, setSelectedBranch] = useState(null);
  const [categories, setCategories] = useState([]);
  const [isMegaMenuOpen, setIsMegaMenuOpen] = useState(false);
  const [activeRootCatId, setActiveRootCatId] = useState('');
  const megaMenuRef = useRef(null);
  const [isBranchDropdownOpen, setIsBranchDropdownOpen] = useState(false);
  const [activeHeaderMapBranch, setActiveHeaderMapBranch] = useState(null);

  const { rootCategories, subCategoriesByParent } = useMemo(() => {
    const roots = categories.filter((c) => !c.parentId);
    const map = new Map();
    categories.forEach((c) => {
      if (c.parentId) {
        const pId = typeof c.parentId === 'object' ? String(c.parentId._id || '') : String(c.parentId);
        if (!map.has(pId)) map.set(pId, []);
        map.get(pId).push(c);
      }
    });
    return {
      rootCategories: roots.length > 0 ? roots : categories,
      subCategoriesByParent: map
    };
  }, [categories]);

  const activeMegaRoot = useMemo(() => {
    if (rootCategories.length === 0) return null;
    return rootCategories.find((c) => String(c._id) === String(activeRootCatId)) || rootCategories[0];
  }, [rootCategories, activeRootCatId]);

  const { userCoords, loading: geoLoading, requestLocation } = useUserLocation(true);

  // Compute distance and sort branches
  const sortedBranches = branches.map((b) => {
    const coords = extractBranchCoordinates(b);
    const distanceKm =
      userCoords && coords
        ? calculateDistanceKm(userCoords.lat, userCoords.lng, coords.lat, coords.lng)
        : null;
    return { ...b, coords, distanceKm };
  }).sort((a, b) => {
    if (a.distanceKm !== null && b.distanceKm !== null) {
      return a.distanceKm - b.distanceKm;
    }
    return 0;
  });
  const [isUserDropdownOpen, setIsUserDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [isSuggestOpen, setIsSuggestOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const searchContainerRef = useRef(null);
  const navContainerRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const isDraggingNav = useRef(false);
  const startX = useRef(0);
  const startScrollLeft = useRef(0);
  const hasMoved = useRef(false);
  const syncedUserIdRef = useRef(null);
  const lastCartSnapshotRef = useRef('');
  const userPickedBranchRef = useRef(
    typeof window !== 'undefined' && Boolean(localStorage.getItem('techone_selected_branch'))
  );

  const toCartSnapshot = (list = []) =>
    JSON.stringify(
      (list || []).map((i) => ({
        p: String(i.productId || ''),
        s: String(i.productSkuId || ''),
        q: Number(i.quantity || 1)
      }))
    );

  useEffect(() => {
    const userId = authUser?._id || authUser?.id || null;
    if (!isAuthenticated || authUser?.role !== 'CUSTOMER' || !userId) {
      syncedUserIdRef.current = null;
      lastCartSnapshotRef.current = '';
      return;
    }
    if (syncedUserIdRef.current === userId) return;

    let cancelled = false;
    cartService
      .getMyCart()
      .then((serverCart) => {
        if (cancelled) return;
        const serverItems = Array.isArray(serverCart?.items) ? serverCart.items : [];
        lastCartSnapshotRef.current = toCartSnapshot(serverItems);
        syncedUserIdRef.current = userId;
        dispatch(setCartItems(serverItems));
      })
      .catch(() => {
        if (!cancelled) {
          syncedUserIdRef.current = userId;
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, authUser, dispatch]);

  useEffect(() => {
    const userId = authUser?._id || authUser?.id || null;
    if (!isAuthenticated || authUser?.role !== 'CUSTOMER' || !userId) return;
    if (syncedUserIdRef.current !== userId) return;

    const snap = toCartSnapshot(cartItems);
    if (snap === lastCartSnapshotRef.current) return;
    lastCartSnapshotRef.current = snap;

    cartService.syncCart(cartItems).catch(() => {
      // Keep local cart fallback if network unavailable
    });
  }, [cartItems, isAuthenticated, authUser]);

  const checkNavScroll = () => {
    const el = navContainerRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollLeft(scrollLeft > 6);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 6);
  };

  useEffect(() => {
    checkNavScroll();
    const el = navContainerRef.current;
    if (!el) return;

    el.addEventListener('scroll', checkNavScroll, { passive: true });
    window.addEventListener('resize', checkNavScroll);
    const timer = setTimeout(checkNavScroll, 300);

    return () => {
      clearTimeout(timer);
      el.removeEventListener('scroll', checkNavScroll);
      window.removeEventListener('resize', checkNavScroll);
    };
  }, [categories]);

  const handleNavScroll = (direction) => {
    const el = navContainerRef.current;
    if (!el) return;
    const scrollAmount = direction === 'left' ? -280 : 280;
    el.scrollBy({ left: scrollAmount, behavior: 'smooth' });
  };

  const handleNavMouseDown = (e) => {
    if (e.button !== 0) return;
    const el = navContainerRef.current;
    if (!el) return;
    isDraggingNav.current = true;
    hasMoved.current = false;
    startX.current = e.pageX - el.offsetLeft;
    startScrollLeft.current = el.scrollLeft;
  };

  const handleNavMouseMove = (e) => {
    if (!isDraggingNav.current) return;
    const el = navContainerRef.current;
    if (!el) return;
    const x = e.pageX - el.offsetLeft;
    const walk = (x - startX.current) * 1.5;
    if (Math.abs(walk) > 4) {
      hasMoved.current = true;
    }
    el.scrollLeft = startScrollLeft.current - walk;
  };

  const handleNavMouseUp = () => {
    if (isDraggingNav.current && hasMoved.current) {
      const preventClick = (clickEvent) => {
        clickEvent.preventDefault();
        clickEvent.stopPropagation();
        window.removeEventListener('click', preventClick, true);
      };
      window.addEventListener('click', preventClick, true);
    }
    isDraggingNav.current = false;
  };

  useEffect(() => {
    const fetchData = async () => {
      const [branchList, catList] = await Promise.all([
        branchService.getBranches(),
        categoryService.getCategories(),
      ]);
      const retailBranches = (Array.isArray(branchList) ? branchList : []).filter(
        (b) => !b.isHeadquarter && b.branchCode !== 'BR-HQ' && b.isActive !== false
      );
      setBranches(retailBranches);
      if (retailBranches.length > 0) {
        const savedId = getSelectedBranchId();
        setSelectedBranch(retailBranches.find((branch) => branch._id === savedId) || retailBranches[0]);
      }
      setCategories(catList);
    };
    fetchData();
  }, []);

  // Auto-suggest search debounce
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      let cancelled = false;
      Promise.resolve().then(() => {
        if (!cancelled) setSuggestions([]);
      });
      return () => {
        cancelled = true;
      };
    }

    let isMounted = true;
    const timer = setTimeout(async () => {
      try {
        const res = await productService.getProducts({ search: q, limit: 5 });
        if (isMounted) {
          setSuggestions(res?.products || []);
        }
      } catch {
        if (isMounted) setSuggestions([]);
      }
    }, 220);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  // Close auto-suggest when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setIsSuggestOpen(false);
      }
      if (megaMenuRef.current && !megaMenuRef.current.contains(e.target)) {
        setIsMegaMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const onBranchChanged = (e) => {
      if (e?.detail?._id) {
        setSelectedBranch(e.detail);
      }
    };
    window.addEventListener('techone-branch-changed', onBranchChanged);
    return () => window.removeEventListener('techone-branch-changed', onBranchChanged);
  }, []);

  useEffect(() => {
    if (userPickedBranchRef.current || !userCoords || sortedBranches.length === 0) return;
    const nearest = sortedBranches[0];
    if (!nearest || nearest.distanceKm === null) return;
    if (String(selectedBranch?._id) === String(nearest._id)) return;

    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setSelectedBranch(nearest);
      try {
        localStorage.setItem('techone_selected_branch', JSON.stringify(nearest));
        window.dispatchEvent(new CustomEvent('techone-branch-changed', { detail: nearest }));
      } catch {
        // ignore
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userCoords, sortedBranches, selectedBranch?._id]);

  const handleSelectBranch = (branch) => {
    userPickedBranchRef.current = true;
    setSelectedBranch(branch);
    setIsBranchDropdownOpen(false);
    try {
      saveSelectedBranch(branch);
      window.dispatchEvent(new CustomEvent('techone-branch-changed', { detail: branch }));
    } catch {
      // ignore
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      setIsSuggestOpen(false);
      setIsMobileMenuOpen(false);
      navigate(`/category/all?search=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  const formatPrice = (val) => {
    return new Intl.NumberFormat('vi-VN', {
      style: 'currency',
      currency: 'VND',
    }).format(val || 0);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      {/* 1. UTILITY BAR (FIGMA #11:1092) */}
      <div className="bg-slate-900 text-slate-300 text-xs py-2 px-4 md:px-12 border-b border-slate-800">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-2">
          <div className="flex items-center gap-3 text-slate-300">
            <span className="flex items-center gap-1.5 text-blue-400 font-medium">
              <Truck className="w-3.5 h-3.5" /> Miễn phí giao hàng đơn từ 500.000đ
            </span>
            <span className="hidden sm:inline text-slate-600">•</span>
            <span className="hidden sm:inline">Đổi trả trong 30 ngày tận nơi</span>
          </div>
          <div className="flex items-center gap-4 text-slate-400">
            <Link to="/order-tracking" className="hover:text-blue-400 transition-colors flex items-center gap-1.5 text-xs">
              <Package className="w-3.5 h-3.5 text-blue-400" />
              <span>Tra cứu đơn hàng</span>
            </Link>
            <span>•</span>
            <span>
              Hotline: <strong className="text-white hover:text-blue-400 cursor-pointer">1800 6868</strong>
            </span>
            <span>•</span>
            <span>Hệ thống 48 cửa hàng toàn quốc</span>
          </div>
        </div>
      </div>

      {/* 2. MAIN HEADER (FIGMA #11:1095) */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 md:px-12 h-20 flex items-center justify-between gap-4 md:gap-8">
          {/* Brand Mark */}
          <Link to="/" className="flex items-center gap-2.5 shrink-0 group">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-xl shadow-md group-hover:bg-blue-700 transition-colors">
              T
            </div>
            <div className="flex flex-col">
              <span className="text-2xl font-bold tracking-tight text-slate-900 leading-none">
                Tech<span className="text-blue-600">One</span>
              </span>
              <span className="text-[10px] text-slate-400 font-medium tracking-wider uppercase mt-0.5">
                Technology Retail
              </span>
            </div>
          </Link>

          {/* Search Bar Auto-suggest */}
          <div ref={searchContainerRef} className="flex-1 max-w-xl relative hidden md:block">
            <form onSubmit={handleSearchSubmit}>
              <div className="relative flex items-center">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setIsSuggestOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setIsSuggestOpen(true);
                  }}
                  placeholder="Tìm MacBook Air M4, iPhone, ASUS ROG, Màn hình... (⌘K)"
                  className="w-full h-11 pl-10 pr-24 text-sm bg-slate-50 border border-slate-200 rounded-xl placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSuggestions([]);
                    }}
                    className="absolute right-21 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="submit"
                  className="absolute right-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
                >
                  Tìm kiếm
                </button>
              </div>
            </form>

            {/* Auto-suggest Dropdown */}
            {isSuggestOpen && searchQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 mt-2 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-50">
                {suggestions.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">
                    Không tìm thấy gợi ý nhanh cho &ldquo;<strong className="text-slate-800">{searchQuery.trim()}</strong>&rdquo;. Nhấn Enter để tìm toàn bộ.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    <div className="px-3.5 py-2 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Sản phẩm gợi ý ({suggestions.length})
                    </div>
                    {suggestions.map((item) => (
                      <button
                        key={item._id || item.id}
                        type="button"
                        onClick={() => {
                          setIsSuggestOpen(false);
                          navigate(`/product/${item.slug}`);
                        }}
                        className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-blue-50/60 text-left transition-colors cursor-pointer"
                      >
                        <img
                          src={item.images?.[0]}
                          alt={item.name}
                          className="w-10 h-10 rounded-lg object-contain bg-slate-50 border border-slate-100 p-1 shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{item.name}</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {item.brand} • {item.specsSummary}
                          </p>
                        </div>
                        <span className="text-xs font-black text-blue-600 shrink-0">
                          {formatPrice(item.price)}
                        </span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={handleSearchSubmit}
                      className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-blue-50 text-blue-600 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>Xem tất cả kết quả cho &ldquo;{searchQuery.trim()}&rdquo;</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Header Action Items */}
          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            {/* Branch Selector Dropdown */}
            <div className="relative">
              <button
                onClick={() => setIsBranchDropdownOpen(!isBranchDropdownOpen)}
                className="hidden lg:flex items-center gap-2 px-3 py-2 rounded-xl text-left hover:bg-slate-50 border border-transparent hover:border-slate-200 transition-all cursor-pointer"
              >
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>
                <div className="flex flex-col text-xs leading-tight">
                  <span className="text-slate-400 font-medium">Chi nhánh:</span>
                  <span className="text-slate-800 font-bold max-w-[130px] truncate">
                    {selectedBranch ? selectedBranch.name.replace('TechOne ', '') : 'Chọn cửa hàng'}
                  </span>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-0.5" />
              </button>

              {isBranchDropdownOpen && (
                <div className="absolute right-0 mt-2 w-96 sm:w-[460px] bg-white rounded-3xl shadow-2xl border border-slate-200/90 p-4 z-50 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-2">
                    <div className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-blue-600" />
                      <span>Hệ thống Showroom TechOne</span>
                    </div>

                    {userCoords ? (
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        Đã định vị
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={requestLocation}
                        disabled={geoLoading}
                        className="text-[10px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded-full flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Compass className="w-3 h-3 text-blue-600" />
                        <span>📍 Tìm gần tôi</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1 scrollbar-thin">
                    {sortedBranches.map((b) => {
                      const isSelected = selectedBranch?._id === b._id;
                      return (
                        <div
                          key={b._id}
                          onClick={() => handleSelectBranch(b)}
                          className={`w-full text-left p-3 rounded-2xl text-xs transition-all flex flex-col gap-1.5 cursor-pointer border ${
                            isSelected
                              ? 'bg-blue-50/70 border-blue-600 ring-1 ring-blue-600/20'
                              : 'bg-white border-slate-100 hover:border-slate-300 hover:bg-slate-50/70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900">{b.name}</span>
                              {b.distanceKm !== null && (
                                <span className="text-[10px] font-bold text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded-md flex items-center gap-1">
                                  <Navigation className="w-2.5 h-2.5 rotate-45" />
                                  {formatDistance(b.distanceKm)}
                                </span>
                              )}
                            </div>
                            {isSelected && (
                              <span className="text-[10px] font-bold text-blue-600 bg-blue-100 px-2 py-0.5 rounded-full">
                                Đang chọn
                              </span>
                            )}
                          </div>

                          {/* Full address - completely visible without line-clamp */}
                          <div className="text-slate-600 text-[11px] leading-relaxed flex items-start gap-1.5 font-normal">
                            <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                            <span>{b.address}</span>
                          </div>

                          {/* Action row: Bản đồ + Chỉ đường */}
                          <div className="pt-1.5 border-t border-slate-100/80 flex items-center justify-between text-[11px] gap-2">
                            {b.phone ? (
                              <span className="text-slate-400">
                                Hotline: <strong className="text-slate-600">{b.phone}</strong>
                              </span>
                            ) : <span />}

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveHeaderMapBranch(b);
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 hover:text-blue-600 font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Compass className="w-3 h-3 text-blue-600" />
                                <span>Xem bản đồ</span>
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
                                className="p-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 transition-colors"
                                title="Mở chỉ đường Google Maps"
                              >
                                <Navigation className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Compare Link */}
            <Link
              to="/compare"
              className="relative p-2.5 rounded-xl hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors"
              title="So sánh sản phẩm"
            >
              <Scale className="w-5 h-5 text-slate-600" />
              {compareCount > 0 && (
                <span className="absolute -top-1 -right-1 w-5 h-5 bg-blue-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center shadow-xs">
                  {compareCount}
                </span>
              )}
            </Link>

            {/* Warranty Check Portal Link */}
            <Link
              to="/warranty-check"
              className="hidden sm:flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-slate-50 text-slate-700 border border-transparent hover:border-slate-200 transition-all cursor-pointer"
            >
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="flex flex-col text-xs leading-tight">
                <span className="text-slate-400 font-medium">Bảo hành</span>
                <span className="text-slate-800 font-bold">Tra cứu e-Warranty</span>
              </div>
            </Link>

            {/* User Account / Auth Dropdown */}
            {isAuthenticated && authUser ? (
              <div className="relative">
                <button
                  onClick={() => setIsUserDropdownOpen(!isUserDropdownOpen)}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-slate-50 text-slate-700 border border-transparent hover:border-slate-200 transition-all cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 font-bold flex items-center justify-center shrink-0 text-xs">
                    {authUser.fullName?.charAt(0)?.toUpperCase() || 'U'}
                  </div>
                  <div className="hidden xl:flex flex-col text-xs leading-tight text-left">
                    <span className="text-slate-400 font-medium">{authUser.role}</span>
                    <span className="text-slate-800 font-bold max-w-[120px] truncate">
                      {authUser.fullName}
                    </span>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden xl:block" />
                </button>

                {isUserDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-slate-100 p-2 z-50 animate-fade-in text-xs">
                    <div className="px-3 py-2 border-b border-slate-100">
                      <p className="font-bold text-slate-900 truncate">{authUser.fullName}</p>
                      <p className="text-[11px] text-slate-400 truncate">{authUser.email}</p>
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700">
                        {authUser.role}
                      </span>
                    </div>

                    <div className="py-1">
                      <Link
                        to="/account/profile"
                        onClick={() => setIsUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-50 text-slate-700 font-semibold transition-colors"
                      >
                        <User className="w-4 h-4 text-blue-600" />
                        <span>Hồ sơ & Sổ địa chỉ</span>
                      </Link>
                      <Link
                        to="/account/orders"
                        onClick={() => setIsUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-50 text-slate-700 font-semibold transition-colors"
                      >
                        <Package className="w-4 h-4 text-blue-600" />
                        <span>Đơn hàng của tôi</span>
                      </Link>

                      {authUser.role === 'CUSTOMER' && <Link
                        to="/account/loyalty"
                        onClick={() => setIsUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Package className="w-4 h-4 text-blue-600" />
                        <span>Điểm và phần thưởng</span>
                      </Link>}
                      {authUser.role !== 'CUSTOMER' && (
                        <Link
                          to={authUser.role === 'SHIPPER' ? '/portal/delivery' : '/portal'}
                          onClick={() => setIsUserDropdownOpen(false)}
                          className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-50 text-slate-700 font-semibold transition-colors"
                        >
                          <LayoutDashboard className="w-4 h-4 text-purple-600" />
                          <span>Cổng quản trị Portal</span>
                        </Link>
                      )}
                    </div>

                    <div className="pt-1 border-t border-slate-100">
                      <button
                        onClick={async () => {
                          try {
                            await axiosClient.post('/auth/logout');
                          } catch {
                            // ignore
                          }
                          dispatch(logout());
                          dispatch(clearCart());
                          setIsUserDropdownOpen(false);
                          navigate('/');
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-red-50 text-red-600 font-semibold transition-colors text-left cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Đăng xuất</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <Link
                to="/login"
                className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-slate-50 text-slate-700 border border-transparent hover:border-slate-200 transition-all cursor-pointer"
              >
                <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <User className="w-4 h-4" />
                </div>
                <div className="hidden xl:flex flex-col text-xs leading-tight text-left">
                  <span className="text-slate-400 font-medium">Tài khoản</span>
                  <span className="text-slate-800 font-bold">Đăng nhập</span>
                </div>
              </Link>
            )}

            {/* Cart Icon & Badge */}
            <Link
              to="/cart"
              className="relative p-2.5 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center transition-colors cursor-pointer"
            >
              <ShoppingBag className="w-5 h-5" />
              {totalCartQuantity > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 bg-red-600 text-white text-[10px] font-black rounded-full flex items-center justify-center shadow-md animate-scale">
                  {totalCartQuantity}
                </span>
              )}
            </Link>

            {/* Mobile Menu Button */}
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="p-2 rounded-xl text-slate-700 hover:bg-slate-100 md:hidden cursor-pointer"
            >
              {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {/* Mobile Search Bar */}
        {isMobileMenuOpen && (
          <div className="px-4 pb-3 md:hidden border-t border-slate-100 pt-3 bg-white">
            <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm kiếm sản phẩm công nghệ..."
                className="flex-1 h-10 px-3.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
              />
              <button
                type="submit"
                className="px-3.5 h-10 text-xs font-bold text-white bg-blue-600 rounded-xl"
              >
                Tìm
              </button>
            </form>
          </div>
        )}

        {/* 3. NAVIGATION BAR (2-Tier Mega Menu + Root Categories + Pinned Tracking Links) */}
        <nav className="border-t border-slate-100 bg-white relative">
          <div className="max-w-7xl mx-auto px-4 md:px-12 relative flex items-center justify-between gap-4">
            {/* Left: 2-Tier Mega Menu Trigger */}
            <div
              ref={megaMenuRef}
              className="relative shrink-0"
              onMouseLeave={() => setIsMegaMenuOpen(false)}
            >
              <button
                type="button"
                onClick={() => setIsMegaMenuOpen((prev) => !prev)}
                onMouseEnter={() => setIsMegaMenuOpen(true)}
                className="flex items-center gap-2 text-blue-600 hover:text-blue-700 h-12 pr-3 font-bold text-sm whitespace-nowrap cursor-pointer"
              >
                <span>☰</span>
                <span>Danh mục sản phẩm</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isMegaMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {isMegaMenuOpen && rootCategories.length > 0 && (
                <div className="absolute left-0 top-full z-50 w-[560px] max-w-[92vw] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden grid grid-cols-12">
                  {/* Left: Root Categories */}
                  <div className="col-span-5 bg-slate-50 border-r border-slate-200 py-2">
                    <Link
                      to="/category/all"
                      onClick={() => setIsMegaMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-2.5 text-xs font-bold text-blue-600 hover:bg-blue-50 transition-colors"
                    >
                      <span>Tất cả sản phẩm</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Link>
                    {rootCategories.map((rootCat) => {
                      const isActive = activeMegaRoot && String(activeMegaRoot._id) === String(rootCat._id);
                      return (
                        <Link
                          key={rootCat._id || rootCat.slug}
                          to={`/category/${rootCat.slug}`}
                          onMouseEnter={() => setActiveRootCatId(rootCat._id)}
                          onClick={() => setIsMegaMenuOpen(false)}
                          className={`flex items-center justify-between px-4 py-2.5 text-xs font-semibold transition-colors ${
                            isActive
                              ? 'bg-white text-blue-600 font-bold border-l-2 border-blue-600'
                              : 'text-slate-700 hover:bg-white hover:text-blue-600'
                          }`}
                        >
                          <span className="truncate">
                            {rootCat.name.replace(' chính hãng', '').replace(' cao cấp', '')}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                        </Link>
                      );
                    })}
                  </div>

                  {/* Right: Subcategories of Hovered Root */}
                  <div className="col-span-7 p-4 flex flex-col justify-between bg-white">
                    {activeMegaRoot ? (
                      <>
                        <div>
                          <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-slate-100">
                            <span className="text-xs font-black text-slate-900 uppercase tracking-wide">
                              {activeMegaRoot.name}
                            </span>
                            <Link
                              to={`/category/${activeMegaRoot.slug}`}
                              onClick={() => setIsMegaMenuOpen(false)}
                              className="text-[11px] font-bold text-blue-600 hover:underline flex items-center gap-0.5"
                            >
                              <span>Xem tất cả</span>
                              <ArrowRight className="w-3 h-3" />
                            </Link>
                          </div>

                          {(subCategoriesByParent.get(String(activeMegaRoot._id)) || []).length > 0 ? (
                            <div className="grid grid-cols-1 gap-1.5">
                              {(subCategoriesByParent.get(String(activeMegaRoot._id)) || []).map((sub) => (
                                <Link
                                  key={sub._id || sub.slug}
                                  to={`/category/${sub.slug}`}
                                  onClick={() => setIsMegaMenuOpen(false)}
                                  className="px-3 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-600 transition-colors flex items-center justify-between"
                                >
                                  <span>{sub.name}</span>
                                  <ArrowRight className="w-3 h-3 opacity-50" />
                                </Link>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-slate-500 py-4">
                              Khám phá toàn bộ sản phẩm thuộc danh mục {activeMegaRoot.name}.
                            </p>
                          )}
                        </div>
                      </>
                    ) : null}
                  </div>
                </div>
              )}
            </div>

            <div className="h-4 w-px bg-slate-200 shrink-0 hidden sm:block" />

            {/* Middle: Scrollable Root Categories Only */}
            <div className="flex-1 min-w-0 relative flex items-center">
              {canScrollLeft && (
                <div className="absolute left-0 z-20 flex items-center h-full pr-4 bg-gradient-to-r from-white via-white/95 to-transparent">
                  <button
                    type="button"
                    onClick={() => handleNavScroll('left')}
                    className="w-7 h-7 rounded-full bg-white border border-slate-200 text-slate-700 hover:text-blue-600 hover:border-blue-400 flex items-center justify-center shadow-md transition-all cursor-pointer"
                    title="Cuộn sang trái"
                    aria-label="Cuộn sang trái"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div
                ref={navContainerRef}
                onMouseDown={handleNavMouseDown}
                onMouseMove={handleNavMouseMove}
                onMouseUp={handleNavMouseUp}
                onMouseLeave={handleNavMouseUp}
                className="flex-1 flex items-center gap-5 overflow-x-auto scrollbar-none h-12 text-sm font-semibold text-slate-600 select-none scroll-smooth cursor-grab active:cursor-grabbing"
              >
                {rootCategories.map((cat) => (
                  <Link
                    key={cat.slug}
                    to={`/category/${cat.slug}`}
                    className={`hover:text-blue-600 transition-colors shrink-0 whitespace-nowrap ${
                      location.pathname.includes(`/category/${cat.slug}`) ? 'text-blue-600 font-bold' : ''
                    }`}
                  >
                    {cat.name.replace(' chính hãng', '').replace(' cao cấp', '')}
                  </Link>
                ))}
              </div>

              {canScrollRight && (
                <div className="absolute right-0 z-20 flex items-center h-full pl-4 bg-gradient-to-l from-white via-white/95 to-transparent">
                  <button
                    type="button"
                    onClick={() => handleNavScroll('right')}
                    className="w-7 h-7 rounded-full bg-white border border-slate-200 text-slate-700 hover:text-blue-600 hover:border-blue-400 flex items-center justify-center shadow-md transition-all cursor-pointer"
                    title="Cuộn sang phải"
                    aria-label="Cuộn sang phải"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Right: Pinned Utility Links (Always Visible!) */}
            <div className="hidden md:flex items-center gap-4 shrink-0 pl-3 border-l border-slate-200 h-6 text-xs font-semibold">
              <Link
                to="/order-tracking"
                className={`inline-flex items-center gap-1.5 hover:text-blue-600 transition-colors whitespace-nowrap ${
                  location.pathname === '/order-tracking' ? 'text-blue-600 font-bold' : 'text-slate-600'
                }`}
              >
                <Truck className="w-3.5 h-3.5 text-blue-600" />
                <span>Tra cứu đơn hàng</span>
              </Link>
              <Link
                to="/warranty-check"
                className={`inline-flex items-center gap-1.5 hover:text-blue-600 transition-colors whitespace-nowrap ${
                  location.pathname === '/warranty-check' ? 'text-blue-600 font-bold' : 'text-slate-600'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Tra cứu bảo hành</span>
              </Link>
            </div>
          </div>
        </nav>
      </header>

      {/* 4. MAIN CONTENT AREA */}
      <main className="flex-1">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>

      {/* 5. STOREFRONT FOOTER (FIGMA #11:1368 - #11:1436) */}
      <footer className="bg-slate-900 text-slate-300 mt-20">
        <div className="border-b border-slate-800 py-10 px-4 md:px-12 bg-slate-900/50">
          <div className="max-w-7xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-800/40 border border-slate-800">
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0">
                <Truck className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-white font-bold text-sm">Giao nhanh 2 giờ</h4>
                <p className="text-slate-400 text-xs mt-0.5">Áp dụng đơn nội thành TP.HCM</p>
              </div>
            </div>

            <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-800/40 border border-slate-800">
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0">
                <RotateCcw className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-white font-bold text-sm">Đổi trả 30 ngày</h4>
                <p className="text-slate-400 text-xs mt-0.5">Miễn phí đổi sản phẩm lỗi</p>
              </div>
            </div>

            <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-800/40 border border-slate-800">
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-white font-bold text-sm">Bảo hành chính hãng</h4>
                <p className="text-slate-400 text-xs mt-0.5">Tra cứu trực tuyến theo Serial</p>
              </div>
            </div>

            <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-800/40 border border-slate-800">
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0">
                <MapPin className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-white font-bold text-sm">48 cửa hàng toàn quốc</h4>
                <p className="text-slate-400 text-xs mt-0.5">Hỗ trợ trải nghiệm & tại chỗ</p>
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-4 md:px-12 py-16 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10">
          <div className="lg:col-span-2 flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-black">
                T
              </div>
              <span className="text-xl font-bold text-white">TechOne Retail</span>
            </div>
            <p className="text-slate-400 text-sm leading-relaxed max-w-sm">
              Chuỗi bán lẻ thiết bị công nghệ chính hãng hàng đầu. Đồng hành cùng bạn trong mọi trải nghiệm số với cam kết chất lượng chuẩn quốc tế.
            </p>
            <div className="flex items-center gap-3 text-xs text-slate-500 mt-2">
              <span className="px-2 py-1 bg-slate-800 rounded text-slate-300 font-semibold">
                ✓ Bộ Công Thương
              </span>
              <span className="px-2 py-1 bg-slate-800 rounded text-slate-300 font-semibold">
                ✓ Thanh toán bảo mật SSL
              </span>
            </div>
          </div>

          <div>
            <h5 className="text-white font-bold text-sm mb-4">Sản phẩm</h5>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li><Link to="/category/laptop" className="hover:text-white transition-colors">Laptop AI & Gaming</Link></li>
              <li><Link to="/category/dien-thoai-tablet" className="hover:text-white transition-colors">Điện thoại &amp; Tablet</Link></li>
              <li><Link to="/category/am-thanh" className="hover:text-white transition-colors">Âm thanh &amp; Tai nghe Hi-Res</Link></li>
              <li><Link to="/category/phu-kien" className="hover:text-white transition-colors">Phụ kiện & Gaming Gear</Link></li>
              <li><Link to="/category/man-hinh" className="hover:text-white transition-colors">Màn hình OLED 2K/4K</Link></li>
            </ul>
          </div>

          <div>
            <h5 className="text-white font-bold text-sm mb-4">Hỗ trợ khách hàng</h5>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li><Link to="/order-tracking" className="hover:text-white transition-colors">Tra cứu tiến độ đơn hàng</Link></li>
              <li><Link to="/warranty-check" className="hover:text-white transition-colors">Tra cứu e-Warranty</Link></li>
              <li><a href="#return" className="hover:text-white transition-colors">Chính sách đổi trả 30 ngày</a></li>
              <li><a href="#installment" className="hover:text-white transition-colors">Hướng dẫn trả góp 0%</a></li>
              <li><a href="#shipping" className="hover:text-white transition-colors">Phương thức giao hàng 2h</a></li>
            </ul>
          </div>

          <div>
            <h5 className="text-white font-bold text-sm mb-4">Tổng đài hỗ trợ</h5>
            <div className="space-y-2 text-sm">
              <div className="text-2xl font-black text-blue-400">1800 6868</div>
              <p className="text-slate-400 text-xs">08:00 – 22:00 (Tất cả các ngày trong tuần)</p>
              <p className="text-slate-400 text-xs">Email: <span className="text-white">hotro@techone.vn</span></p>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800 py-6 px-4 md:px-12 text-center text-xs text-slate-500">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-2">
            <span>© 2026 TechOne Retail Omnichannel Platform. Bảo lưu mọi quyền.</span>
            <div className="flex gap-4 text-slate-400">
              <span>Điều khoản sử dụng</span>
              <span>•</span>
              <span>Chính sách bảo mật</span>
              <span>•</span>
              <span>Sitemap</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Header Branch Map Modal */}
      <BranchMapModal
        isOpen={Boolean(activeHeaderMapBranch)}
        onClose={() => setActiveHeaderMapBranch(null)}
        branch={activeHeaderMapBranch}
        userCoords={userCoords}
        onSelectBranch={(b) => {
          handleSelectBranch(b);
        }}
      />
    </div>
  );
};

export default StorefrontLayout;
