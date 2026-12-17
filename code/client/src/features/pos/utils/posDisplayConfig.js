import { useState, useEffect, useCallback } from 'react';

const STORAGE_KEY = 'techone_pos_display_prefs_v1';

export const DEFAULT_POS_DISPLAY_PREFS = {
  showVariantAttrs: true,
  showBrandCategory: true,
  showUnit: true,
  showSpecs: true,
  showSerialBadge: true
};

export const POS_DISPLAY_OPTIONS = [
  { key: 'showVariantAttrs', label: 'Thuộc tính biến thể (Màu, RAM, ROM...)' },
  { key: 'showBrandCategory', label: 'Thương hiệu & Danh mục' },
  { key: 'showUnit', label: 'Đơn vị tính (Cái, Bộ, Hộp...)' },
  { key: 'showSpecs', label: 'Thông số kỹ thuật tóm tắt' },
  { key: 'showSerialBadge', label: 'Loại quản lý (Serial / Số lượng)' }
];

export const readPosDisplayPrefs = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_POS_DISPLAY_PREFS;
    return { ...DEFAULT_POS_DISPLAY_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_POS_DISPLAY_PREFS;
  }
};

export const usePosDisplayPrefs = () => {
  const [prefs, setPrefs] = useState(readPosDisplayPrefs);

  useEffect(() => {
    const onStorage = () => setPrefs(readPosDisplayPrefs());
    window.addEventListener('techone-pos-display-updated', onStorage);
    return () => window.removeEventListener('techone-pos-display-updated', onStorage);
  }, []);

  const togglePref = useCallback((key) => {
    const current = readPosDisplayPrefs();
    const next = { ...current, [key]: !current[key] };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
    setPrefs(next);
    window.dispatchEvent(new Event('techone-pos-display-updated'));
  }, []);

  return { prefs, togglePref };
};
