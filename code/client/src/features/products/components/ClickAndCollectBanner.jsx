import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Store, ArrowRight, CheckCircle2, MapPin, AlertCircle } from 'lucide-react';
import { branchService } from '../../branches/services/branchService.js';

export const ClickAndCollectBanner = () => {
  const [keyword, setKeyword] = useState('');
  const [branches, setBranches] = useState([]);
  const [matchedBranches, setMatchedBranches] = useState(null);

  useEffect(() => {
    let active = true;
    branchService
      .getBranches()
      .then((list) => {
        if (!active) return;
        const retail = (Array.isArray(list) ? list : []).filter(
          (b) => !b.isHeadquarter && b.branchCode !== 'BR-HQ' && b.isActive !== false
        );
        setBranches(retail);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSearch = (e) => {
    e.preventDefault();
    const q = keyword.trim().toLowerCase();
    if (!q) {
      setMatchedBranches(branches);
      return;
    }
    const found = branches.filter(
      (b) =>
        (b.name || '').toLowerCase().includes(q) ||
        (b.address || '').toLowerCase().includes(q) ||
        (b.branchCode || '').toLowerCase().includes(q)
    );
    setMatchedBranches(found);
  };

  return (
    <section className="my-14 rounded-3xl bg-gradient-to-r from-blue-600 to-indigo-700 text-white p-8 lg:p-12 shadow-xl relative overflow-hidden">
      <div className="absolute top-0 right-0 -mr-16 -mt-16 w-80 h-80 bg-white/10 rounded-full blur-2xl pointer-events-none" />

      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center relative z-10">
        <div className="lg:col-span-7 flex flex-col gap-4">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 backdrop-blur-xs text-xs font-bold uppercase tracking-wider text-white w-fit">
            <Store className="w-3.5 h-3.5" /> Click & Collect
          </div>

          <h2 className="text-2xl sm:text-4xl font-black text-white leading-tight">
            Đặt online, nhận tại cửa hàng chỉ sau 30 phút.
          </h2>

          <p className="text-blue-100 text-sm leading-relaxed max-w-xl">
            Kiểm tra tồn kho thời gian thực trên toàn chuỗi showroom TechOne.
            Giữ hàng miễn phí, mở hộp kiểm tra kỹ thuật trực tiếp trước khi thanh toán.
          </p>

          <form onSubmit={handleSearch} className="mt-2 flex flex-col sm:flex-row gap-2 max-w-lg">
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Nhập quận/huyện (VD: Quận 1, Thủ Đức, Quận 5...)"
              className="flex-1 px-4 py-3 rounded-xl bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
            />
            <button
              type="submit"
              className="px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0"
            >
              <span>Tìm chi nhánh</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {matchedBranches !== null && (
            matchedBranches.length > 0 ? (
              <div className="mt-1 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Tìm thấy {matchedBranches.length} showroom sẵn sàng phục vụ Click &amp; Collect:</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {matchedBranches.map((b) => (
                    <Link
                      key={b._id}
                      to="/category/all"
                      onClick={() => {
                        try {
                          localStorage.setItem('techone_selected_branch', JSON.stringify(b));
                          window.dispatchEvent(new CustomEvent('techone-branch-changed', { detail: b }));
                        } catch {
                          // ignore
                        }
                      }}
                      className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs transition-colors block"
                    >
                      <p className="font-bold text-white flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span className="truncate">{b.name}</span>
                      </p>
                      <p className="text-[11px] text-blue-100 truncate mt-0.5">{b.address}</p>
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs font-medium text-amber-200 mt-1">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Không tìm thấy showroom khớp &ldquo;{keyword.trim()}&rdquo;. Thử tìm &ldquo;Quận 1&rdquo; hoặc &ldquo;Thủ Đức&rdquo;.</span>
              </div>
            )
          )}
        </div>

        <div className="lg:col-span-5 flex justify-center">
          <div className="relative rounded-2xl overflow-hidden shadow-2xl border-4 border-white/20 max-w-sm w-full">
            <img
              src="https://images.unsplash.com/photo-1555421689-491a97ff2040?auto=format&fit=crop&w=700&q=80"
              alt="TechOne Store Experience"
              className="w-full h-56 object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-900/80 via-transparent to-transparent flex items-end p-4">
              <span className="text-xs font-semibold text-white">Showroom TechOne Flagship Q.1</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ClickAndCollectBanner;
