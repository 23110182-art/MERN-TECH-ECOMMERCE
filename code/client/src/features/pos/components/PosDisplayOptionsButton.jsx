import { useState, useRef, useEffect } from 'react';
import { SlidersHorizontal, Check } from 'lucide-react';
import { POS_DISPLAY_OPTIONS, usePosDisplayPrefs } from '../utils/posDisplayConfig.js';

export const PosDisplayOptionsButton = ({ label = 'Hiển thị' }) => {
  const [open, setOpen] = useState(false);
  const { prefs, togglePref } = usePosDisplayPrefs();
  const ref = useRef(null);

  useEffect(() => {
    const onOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        title="Tùy chỉnh thông tin sản phẩm hiển thị"
      >
        <SlidersHorizontal className="w-3 h-3 text-cyan-400" />
        <span>{label}</span>
      </button>

      {open && (
        <div className="absolute right-0 mt-1.5 w-64 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-2 z-50 space-y-1 text-left">
          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-800">
            Tùy chọn hiển thị thông tin
          </div>
          {POS_DISPLAY_OPTIONS.map((opt) => {
            const active = Boolean(prefs[opt.key]);
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => togglePref(opt.key)}
                className="w-full px-2 py-1.5 rounded-lg hover:bg-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-200 cursor-pointer"
              >
                <span>{opt.label}</span>
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center border ${
                    active
                      ? 'bg-blue-600 border-blue-500 text-white'
                      : 'bg-slate-950 border-slate-700 text-transparent'
                  }`}
                >
                  <Check className="w-3 h-3" />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default PosDisplayOptionsButton;
