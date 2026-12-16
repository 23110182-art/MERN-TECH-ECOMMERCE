import { useState, useMemo } from 'react';
import { Search, Filter, Store, KeyRound, X, ArrowLeftRight } from 'lucide-react';
import DataTablePagination from '../../../components/common/DataTablePagination';

export const UserRbacTable = ({
  users = [],
  branches = [],
  currentUserId = '',
  onUpdateUserRole,
  onUpdateUserBranch,
  onToggleUserActive,
  onResetUserPassword
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Branch transfer confirmation state
  const [pendingBranchChange, setPendingBranchChange] = useState(null);

  // Quick password reset modal state
  const [passwordTarget, setPasswordTarget] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        u.fullName?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.phone?.includes(searchTerm);
      const matchRole = roleFilter === 'ALL' || u.role === roleFilter;
      const uBranchId =
        typeof u.branchId === 'object' ? u.branchId?._id || '' : u.branchId || '';
      const matchBranch =
        branchFilter === 'ALL'
          ? true
          : branchFilter === 'NONE'
          ? !uBranchId
          : String(uBranchId) === String(branchFilter);
      return matchSearch && matchRole && matchBranch;
    });
  }, [users, searchTerm, roleFilter, branchFilter]);

  const paginatedUsers = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredUsers.slice(start, start + pageSize);
  }, [filteredUsers, currentPage, pageSize]);

  const getRoleBadge = (role) => {
    switch (role) {
      case 'SUPER_ADMIN':
        return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
      case 'BRANCH_MANAGER':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'CUSTOMER':
        return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
      default:
        return 'bg-slate-800 text-slate-300 border-slate-700';
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl text-slate-100">
      {/* Toolbar */}
      <div className="p-4 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-950/60">
        <div className="relative max-w-sm w-full">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Tìm theo tên, email, SĐT nhân sự..."
            className="w-full pl-8 pr-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-700 text-xs">
            <Store className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={branchFilter}
              onChange={(e) => {
                setBranchFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-300 text-xs focus:outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-slate-900">Tất cả chi nhánh</option>
              <option value="NONE" className="bg-slate-900">Toàn chuỗi (HQ) / Khách B2C</option>
              {branches.map((b) => (
                <option key={b._id} value={b._id} className="bg-slate-900">
                  {b.name} ({b.branchCode})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-700 text-xs">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-300 text-xs focus:outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-slate-900">Tất cả vai trò</option>
              <option value="SUPER_ADMIN" className="bg-slate-900">SUPER_ADMIN (Trụ sở)</option>
              <option value="BRANCH_MANAGER" className="bg-slate-900">BRANCH_MANAGER (Cửa hàng trưởng)</option>
              <option value="STAFF" className="bg-slate-900">STAFF (Thu ngân / KTV)</option>
              <option value="SHIPPER" className="bg-slate-900">SHIPPER (Nhân viên giao hàng)</option>
              <option value="CUSTOMER" className="bg-slate-900">CUSTOMER (Khách hàng B2C)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-300">
          <thead>
            <tr className="bg-slate-950 border-b border-slate-800 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              <th className="py-3 px-4">Nhân sự / Tài khoản</th>
              <th className="py-3 px-4">Liên hệ</th>
              <th className="py-3 px-4">Chi nhánh công tác</th>
              <th className="py-3 px-4">Vai trò RBAC</th>
              <th className="py-3 px-4 text-center">Trạng thái</th>
              <th className="py-3 px-4 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60 font-medium">
            {filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-xs text-slate-400">
                  Không tìm thấy tài khoản nào phù hợp với điều kiện lọc.
                </td>
              </tr>
            ) : (
              paginatedUsers.map((user) => {
                const isActive = user.isActive !== false;
                const isSelf = currentUserId && String(user._id) === String(currentUserId);
                const currentBranchId =
                  typeof user.branchId === 'object'
                    ? user.branchId?._id || ''
                    : user.branchId || '';
                const isBranchDisabled =
                  user.role === 'SUPER_ADMIN' || user.role === 'CUSTOMER';
                const selectableBranches = branches.filter(
                  (b) => b.isActive !== false || String(b._id) === String(currentBranchId)
                );

                return (
                  <tr key={user._id || user.email} className="hover:bg-slate-850/60 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-xs text-slate-300">
                          {user.fullName?.slice(0, 2).toUpperCase() || 'NV'}
                        </div>
                        <div>
                          <div className="font-bold text-slate-100">{user.fullName}</div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            ID: {user._id?.slice(-6) || '------'}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="text-slate-300">{user.email}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {user.phone || 'Chưa cập nhật'}
                      </div>
                    </td>

                    {/* Branch selector */}
                    <td className="py-3 px-4">
                      <select
                        value={isBranchDisabled ? '' : currentBranchId}
                        disabled={isBranchDisabled}
                        onChange={(e) => {
                          const nextBranchId = e.target.value || null;
                          if (String(nextBranchId || '') === String(currentBranchId || '')) return;
                          const nextBranchObj = branches.find((b) => String(b._id) === String(nextBranchId));
                          setPendingBranchChange({
                            user,
                            nextBranchId,
                            nextBranchName: nextBranchObj
                              ? `${nextBranchObj.name} (${nextBranchObj.branchCode})`
                              : 'Chưa phân chi nhánh'
                          });
                        }}
                        className="px-2 py-1 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <option value="">
                          {user.role === 'CUSTOMER'
                            ? '-- Khách hàng toàn hệ thống --'
                            : '-- Toàn chuỗi (HQ) --'}
                        </option>
                        {selectableBranches.map((b) => (
                          <option key={b._id} value={b._id}>
                            {b.name} ({b.branchCode}){b.isActive === false ? ' [Ngừng HĐ]' : ''}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* Role selector */}
                    <td className="py-3 px-4">
                      <select
                        value={user.role}
                        disabled={isSelf}
                        title={isSelf ? 'Không thể tự thay đổi vai trò của chính mình' : undefined}
                        onChange={(e) =>
                          onUpdateUserRole(user._id, e.target.value, currentBranchId)
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border focus:outline-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${getRoleBadge(
                          user.role
                        )}`}
                      >
                        <option value="STAFF" className="bg-slate-900 text-slate-200">
                          STAFF
                        </option>
                        <option value="SHIPPER" className="bg-slate-900 text-blue-400">
                          SHIPPER
                        </option>
                        <option value="BRANCH_MANAGER" className="bg-slate-900 text-blue-400">
                          BRANCH_MANAGER
                        </option>
                        <option value="SUPER_ADMIN" className="bg-slate-900 text-purple-400">
                          SUPER_ADMIN
                        </option>
                        <option value="CUSTOMER" className="bg-slate-900 text-emerald-400">
                          CUSTOMER
                        </option>
                      </select>
                    </td>

                    {/* Active Toggle */}
                    <td className="py-3 px-4 text-center">
                      <button
                        type="button"
                        disabled={isSelf}
                        title={isSelf ? 'Không thể tự khóa tài khoản đang đăng nhập' : undefined}
                        onClick={() => onToggleUserActive(user._id, !isActive)}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          isActive
                            ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/30'
                            : 'bg-rose-500/20 text-rose-400 border-rose-500/30 hover:bg-rose-500/30'
                        }`}
                      >
                        {isActive ? 'Hoạt động' : 'Tạm khóa'}
                      </button>
                    </td>

                    {/* Actions */}
                    <td className="py-3 px-4 text-right">
                      {onResetUserPassword && (
                        <button
                          type="button"
                          onClick={() => {
                            setPasswordTarget(user);
                            setNewPassword('');
                            setConfirmPassword('');
                            setPwdError('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3 text-amber-400" />
                          <span>Đổi MK</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <DataTablePagination
        currentPage={currentPage}
        pageSize={pageSize}
        totalItems={filteredUsers.length}
        onPageChange={setCurrentPage}
        onPageSizeChange={(newSize) => {
          setPageSize(newSize);
          setCurrentPage(1);
        }}
        variant="dark"
        itemLabel="tài khoản"
      />

      {/* Confirm Branch Transfer Modal */}
      {pendingBranchChange && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPendingBranchChange(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400">
                <ArrowLeftRight className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-black text-slate-100">Xác nhận điều chuyển chi nhánh?</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Điều chuyển nhân sự <strong className="text-slate-100">{pendingBranchChange.user.fullName}</strong> sang{' '}
                  <strong className="text-blue-300">{pendingBranchChange.nextBranchName}</strong>? Các lịch ca tương lai ở chi nhánh cũ (nếu có) sẽ được tự động hủy và hệ thống sẽ chặn nếu đang có ca POS chưa chốt.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setPendingBranchChange(null)}
                className="px-4 py-1.5 rounded-xl border border-slate-700 text-xs font-bold text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = pendingBranchChange;
                  setPendingBranchChange(null);
                  await onUpdateUserBranch(target.user._id, target.nextBranchId);
                }}
                className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white cursor-pointer"
              >
                Xác nhận chuyển
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Password Reset Modal */}
      {passwordTarget && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPasswordTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-black text-slate-100">
                  Cấp lại mật khẩu: {passwordTarget.fullName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTarget(null)}
                className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pwdError && (
              <div className="p-2.5 rounded-xl bg-rose-950/80 border border-rose-500/40 text-xs text-rose-300">
                {pwdError}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setPwdError('');
                if (newPassword.length < 6) {
                  setPwdError('Mật khẩu mới phải có ít nhất 6 ký tự.');
                  return;
                }
                if (newPassword !== confirmPassword) {
                  setPwdError('Mật khẩu xác nhận không khớp.');
                  return;
                }
                setPwdSaving(true);
                try {
                  await onResetUserPassword(passwordTarget._id, newPassword);
                  setPasswordTarget(null);
                } catch (err) {
                  setPwdError(err.response?.data?.message || err.message || 'Lỗi đổi mật khẩu.');
                } finally {
                  setPwdSaving(false);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Mật khẩu mới (tối thiểu 6 ký tự):
                </label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Xác nhận mật khẩu mới:
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setPasswordTarget(null)}
                  className="px-4 py-1.5 rounded-xl border border-slate-700 text-xs font-bold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={pwdSaving}
                  className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  {pwdSaving ? 'Đang lưu...' : 'Lưu mật khẩu mới'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default UserRbacTable;
