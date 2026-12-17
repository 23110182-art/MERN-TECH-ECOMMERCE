const key = 'techone_selected_branch';

export function getSelectedBranchId() {
  const saved = localStorage.getItem(key);
  if (!saved) return '';
  try {
    const stored = JSON.parse(saved);
    return typeof stored === 'string' ? stored : stored?._id || '';
  } catch {
    return saved;
  }
}

export function saveSelectedBranch(branch) {
  if (branch?._id) localStorage.setItem(key, JSON.stringify(branch));
}
