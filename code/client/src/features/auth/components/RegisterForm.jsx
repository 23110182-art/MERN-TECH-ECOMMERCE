import { useState, useMemo, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import {
  User,
  Phone,
  Mail,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  ArrowLeft,
  ShieldCheck
} from 'lucide-react';
import axiosClient from '../../../services/axiosClient.js';
import { setCredentials } from '../../../store/slices/authSlice.js';
import { setCartItems } from '../../../store/slices/cartSlice.js';
import { cartService } from '../../cart/services/cartService.js';

export const RegisterForm = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
    agreeTerms: true
  });

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [step, setStep] = useState('FORM'); // 'FORM' | 'OTP'
  const [otp, setOtp] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [otpInfo, setOtpInfo] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Password strength calculation
  const passwordStrength = useMemo(() => {
    const pwd = formData.password;
    if (!pwd) return { score: 0, label: 'Chưa nhập', color: 'bg-slate-200' };
    let score = 0;
    if (pwd.length >= 6) score += 1;
    if (pwd.length >= 8) score += 1;
    if (/[A-Z]/.test(pwd) || /[a-z]/.test(pwd)) score += 1;
    if (/[0-9]/.test(pwd)) score += 1;
    if (/[^A-Za-z0-9]/.test(pwd)) score += 1;

    if (score <= 2) return { score: 1, label: 'Yếu', color: 'bg-red-500' };
    if (score <= 3) return { score: 2, label: 'Trung bình', color: 'bg-amber-500' };
    return { score: 3, label: 'Mạnh', color: 'bg-emerald-500' };
  }, [formData.password]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
    setError('');
  };

  const sendOtpRequest = async () => {
    const cleanPhone = formData.phone.trim();
    const cleanEmail = formData.email.trim().toLowerCase();
    await axiosClient.post('/auth/register/send-otp', {
      fullName: formData.fullName.trim(),
      phone: cleanPhone,
      email: cleanEmail,
      password: formData.password
    });
    setResendCooldown(30);
    setOtpInfo(`Mã OTP 6 chữ số đã được gửi tới ${cleanEmail}. Vui lòng kiểm tra hộp thư (hoặc thư mục Spam).`);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (step === 'FORM') {
      if (!formData.fullName.trim()) {
        setError('Vui lòng nhập Họ và tên');
        return;
      }
      const cleanPhone = formData.phone.trim();
      if (!cleanPhone) {
        setError('Vui lòng nhập Số điện thoại');
        return;
      }
      if (!/^(0|\+84)(3|5|7|8|9)[0-9]{8}$/.test(cleanPhone)) {
        setError('Số điện thoại không hợp lệ (gồm 10 chữ số chuẩn Việt Nam, VD: 0912345678)');
        return;
      }
      if (!formData.email.trim()) {
        setError('Vui lòng nhập Email');
        return;
      }
      if (!formData.password) {
        setError('Vui lòng nhập Mật khẩu');
        return;
      }
      if (formData.password.length < 6 || !(/[A-Za-z]/.test(formData.password) && /[0-9]/.test(formData.password))) {
        setError('Mật khẩu phải có tối thiểu 6 ký tự, bao gồm cả chữ cái và chữ số');
        return;
      }
      if (formData.password !== formData.confirmPassword) {
        setError('Mật khẩu xác nhận không trùng khớp');
        return;
      }
      if (!formData.agreeTerms) {
        setError('Bạn cần đồng ý với Điều khoản dịch vụ và Chính sách bảo mật');
        return;
      }

      try {
        setLoading(true);
        await sendOtpRequest();
        setOtp('');
        setStep('OTP');
      } catch (err) {
        setError(
          err.response?.data?.message ||
            err.message ||
            'Không thể gửi mã OTP. Vui lòng kiểm tra lại thông tin.'
        );
      } finally {
        setLoading(false);
      }
      return;
    }

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Vui lòng nhập đủ 6 chữ số OTP được gửi qua Email');
      return;
    }

    try {
      setLoading(true);
      const res = await axiosClient.post('/auth/register/verify-otp', {
        fullName: formData.fullName.trim(),
        phone: formData.phone.trim(),
        email: formData.email.trim().toLowerCase(),
        password: formData.password,
        otp: cleanOtp
      });

      const user = res?.data?.user;
      const accessToken = res?.data?.accessToken;
      if (user && accessToken) {
        dispatch(setCredentials({ user, accessToken }));
        if (user.role === 'CUSTOMER') {
          try {
            const localItems = JSON.parse(localStorage.getItem('techone_cart') || '[]');
            const mergedCart = await cartService.mergeCart(Array.isArray(localItems) ? localItems : []);
            if (mergedCart?.items) {
              dispatch(setCartItems(mergedCart.items));
            }
          } catch {
            // Keep local cart fallback
          }
        }
      }

      setSuccess(true);
      setTimeout(() => {
        navigate(user && accessToken ? '/' : '/login', {
          replace: true,
          state: { message: 'Xác thực OTP và đăng ký tài khoản thành công!' }
        });
      }, 1200);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          'Xác thực OTP thất bại. Vui lòng kiểm tra lại mã OTP.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-lg mx-auto">
      {/* Brand Header */}
      <div className="text-center mb-8">
        <Link to="/" className="inline-flex items-center gap-2 mb-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white font-black text-xl shadow-lg shadow-blue-500/30">
            T
          </div>
          <span className="text-2xl font-black tracking-tight text-slate-900">
            Tech<span className="text-blue-600">One</span>
          </span>
        </Link>
        <h1 className="text-2xl font-black text-slate-900 tracking-tight">Tạo tài khoản thành viên</h1>
        <p className="text-xs text-slate-500 mt-1">
          Nhận ưu đãi độc quyền, tích điểm mua sắm và theo dõi e-Warranty dễ dàng
        </p>
      </div>

      <div className="bg-white rounded-3xl border border-slate-200/80 p-8 shadow-xl shadow-slate-200/40">
        {success && (
          <div className="mb-6 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-3 animate-fade-in">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <p className="font-bold">Đăng ký tài khoản thành công!</p>
              <p className="text-[11px] text-emerald-600">
                Đã tự động đăng nhập • Đang chuyển hướng về Trang chủ...
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-6 p-4 rounded-2xl bg-red-50 border border-red-200/80 text-red-700 text-xs flex items-start gap-3 animate-fade-in">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="leading-relaxed">{error}</div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {step === 'OTP' ? (
            <div className="space-y-4 animate-fade-in">
              <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200/80 text-xs text-blue-900 flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">Xác thực Email đăng ký</p>
                  <p className="text-blue-800 leading-relaxed">{otpInfo}</p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Nhập mã OTP (6 chữ số)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => {
                    setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setError('');
                  }}
                  placeholder="• • • • • •"
                  disabled={loading || success}
                  className="w-full py-3.5 px-4 text-center text-2xl font-mono font-black tracking-[0.6em] rounded-2xl border border-slate-200 text-slate-900 placeholder:text-slate-300 focus:outline-hidden focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition-all"
                />
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  disabled={loading || success}
                  onClick={() => {
                    setStep('FORM');
                    setError('');
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Sửa lại thông tin</span>
                </button>

                <button
                  type="button"
                  disabled={resendCooldown > 0 || loading || success}
                  onClick={async () => {
                    setError('');
                    try {
                      setLoading(true);
                      await sendOtpRequest();
                    } catch (err) {
                      setError(err.response?.data?.message || err.message || 'Không thể gửi lại mã OTP.');
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="font-bold text-blue-600 hover:text-blue-700 disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed"
                >
                  {resendCooldown > 0 ? `Gửi lại mã (${resendCooldown}s)` : 'Gửi lại mã OTP'}
                </button>
              </div>

              <button
                type="submit"
                disabled={loading || success}
                className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>ĐANG XÁC THỰC OTP...</span>
                  </>
                ) : (
                  <>
                    <span>XÁC NHẬN &amp; TẠO TÀI KHOẢN</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          ) : (
          <>
          {/* Full Name */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Họ và tên</label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                <User className="w-4 h-4" />
              </div>
              <input
                type="text"
                name="fullName"
                value={formData.fullName}
                onChange={handleChange}
                placeholder="Nguyễn Văn A"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition-all"
                disabled={loading}
              />
            </div>
          </div>

          {/* Phone & Email Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Số điện thoại</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Phone className="w-4 h-4" />
                </div>
                <input
                  type="tel"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder="0912345678"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition-all"
                  disabled={loading}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Email</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="name@example.com"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition-all"
                  disabled={loading}
                />
              </div>
            </div>
          </div>

          {/* Password & Confirm */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Mật khẩu</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  value={formData.password}
                  onChange={handleChange}
                  placeholder="Tối thiểu 6 ký tự (chữ & số)"
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition-all"
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Xác nhận mật khẩu
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  name="confirmPassword"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  placeholder="Nhập lại mật khẩu"
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition-all"
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-3.5 h-3.5" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Password Strength Meter */}
          {formData.password && (
            <div className="space-y-1 pt-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Độ mạnh mật khẩu:</span>
                <span className="font-bold text-slate-700">{passwordStrength.label}</span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden flex gap-1">
                <div
                  className={`h-full transition-all duration-300 ${
                    passwordStrength.score >= 1 ? passwordStrength.color : 'bg-transparent'
                  }`}
                  style={{ width: '33.33%' }}
                />
                <div
                  className={`h-full transition-all duration-300 ${
                    passwordStrength.score >= 2 ? passwordStrength.color : 'bg-transparent'
                  }`}
                  style={{ width: '33.33%' }}
                />
                <div
                  className={`h-full transition-all duration-300 ${
                    passwordStrength.score >= 3 ? passwordStrength.color : 'bg-transparent'
                  }`}
                  style={{ width: '33.33%' }}
                />
              </div>
            </div>
          )}

          {/* Terms checkbox */}
          <div className="pt-2">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                name="agreeTerms"
                checked={formData.agreeTerms}
                onChange={handleChange}
                className="w-4 h-4 mt-0.5 text-blue-600 rounded-md border-slate-300 focus:ring-blue-500 cursor-pointer"
              />
              <span className="text-xs text-slate-600 leading-relaxed">
                Tôi đồng ý với{' '}
                <span className="font-semibold text-blue-600 hover:underline">
                  Điều khoản dịch vụ
                </span>{' '}
                và{' '}
                <span className="font-semibold text-blue-600 hover:underline">
                  Chính sách bảo mật
                </span>{' '}
                của TechOne.
              </span>
            </label>
          </div>

          {/* Submit CTA */}
          <button
            type="submit"
            disabled={loading || success}
            className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed mt-2"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>ĐANG KHỞI TẠO TÀI KHOẢN...</span>
              </>
            ) : (
              <>
                <span>NHẬN MÃ OTP ĐĂNG KÝ</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
          </>
          )}
        </form>
      </div>

      {/* Footer Login Link */}
      <div className="text-center mt-6 text-xs text-slate-500">
        Đã có tài khoản?{' '}
        <Link to="/login" className="font-bold text-blue-600 hover:text-blue-700 hover:underline">
          Đăng nhập ngay
        </Link>
      </div>
    </div>
  );
};

export default RegisterForm;
