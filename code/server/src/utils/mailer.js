import nodemailer from 'nodemailer';

const escapeHtml = (str = '') =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatVnd = (amount) =>
  `${new Intl.NumberFormat('vi-VN').format(Number(amount || 0))} ₫`;

const isMailConfigured = () => {
  if (process.env.NODE_ENV === 'test') return false;
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!user || !pass) return false;
  if (user === 'your_email@gmail.com' || pass === 'your_app_password_here') return false;
  return true;
};

let cachedTransporter = null;

const getTransporter = () => {
  if (cachedTransporter) return cachedTransporter;
  const port = Number(process.env.SMTP_PORT) || 587;
  cachedTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER.trim(),
      pass: process.env.SMTP_PASS.trim()
    }
  });
  return cachedTransporter;
};

const getFromAddress = () => {
  const name = (process.env.MAIL_FROM_NAME || 'TechOne Vietnam').replace(/"/g, '');
  const address = process.env.MAIL_FROM_ADDRESS || process.env.SMTP_USER || 'noreply@techone.vn';
  return `"${name}" <${address}>`;
};

const getClientUrl = () => (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');

export async function sendMailSafe({ to, subject, html, text }) {
  if (!to) return { skipped: true, reason: 'NO_RECIPIENT' };
  if (!isMailConfigured()) {
    if (process.env.NODE_ENV !== 'test') {
      console.info(`[TechOne Mailer] (SMTP chưa cấu hình) Bỏ qua gửi tới ${to} — Subject: "${subject}"`);
    }
    return { skipped: true, reason: 'SMTP_NOT_CONFIGURED' };
  }

  try {
    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: getFromAddress(),
      to,
      subject,
      text,
      html
    });
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[TechOne Mailer] Lỗi gửi email tới ${to}:`, err?.message || err);
    return { sent: false, error: err?.message || 'MAIL_SEND_FAILED' };
  }
}

export async function sendResetPasswordEmail({ to, fullName, resetToken }) {
  const resetLink = `${getClientUrl()}/reset-password?token=${encodeURIComponent(resetToken)}`;
  const safeName = escapeHtml(fullName || 'Quý khách');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background: #2563eb; padding: 20px 24px; color: #ffffff;">
        <h2 style="margin: 0; font-size: 18px;">TechOne — Khôi phục mật khẩu</h2>
      </div>
      <div style="padding: 24px; line-height: 1.6; font-size: 14px;">
        <p>Xin chào <strong>${safeName}</strong>,</p>
        <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản TechOne của bạn. Vui lòng bấm nút bên dưới để tạo mật khẩu mới (liên kết có hiệu lực trong <strong>15 phút</strong>):</p>
        <p style="text-align: center; margin: 24px 0;">
          <a href="${resetLink}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: bold; padding: 12px 24px; border-radius: 10px;">
            Đặt lại mật khẩu ngay
          </a>
        </p>
        <p style="font-size: 12px; color: #64748b;">Nếu nút không hoạt động, hãy copy liên kết sau vào trình duyệt:<br/>
          <span style="word-break: break-all; color: #2563eb;">${escapeHtml(resetLink)}</span>
        </p>
        <p style="font-size: 12px; color: #64748b; margin-top: 20px;">Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.</p>
      </div>
    </div>
  `;

  return sendMailSafe({
    to,
    subject: '[TechOne] Liên kết đặt lại mật khẩu tài khoản của bạn',
    text: `Xin chào ${fullName || 'Quý khách'}, truy cập liên kết sau để đặt lại mật khẩu (hiệu lực 15 phút): ${resetLink}`,
    html
  });
}

export async function sendOrderConfirmationEmail({ to, order, branch }) {
  if (!to || !order) return { skipped: true };

  const orderCode = order.orderCode || '';
  const phone = order.shippingAddress?.phone || order.customerInfo?.phone || '';
  const trackingUrl = `${getClientUrl()}/order-tracking?orderCode=${encodeURIComponent(orderCode)}&phone=${encodeURIComponent(phone)}`;
  const isClickCollect = order.fulfillmentMethod === 'CLICK_COLLECT';

  const itemsHtml = (order.items || [])
    .map(
      (it) => `
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9;">
          <strong>${escapeHtml(it.productName)}</strong><br/>
          <span style="font-size: 12px; color: #64748b;">SKU: ${escapeHtml(it.sku)} • SL: ${Number(it.quantity || 1)}</span>
        </td>
        <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: right; font-weight: bold;">
          ${formatVnd(it.subtotal || Number(it.unitPrice || 0) * Number(it.quantity || 1))}
        </td>
      </tr>`
    )
    .join('');

  const fulfillmentBlock = isClickCollect
    ? `<p><strong>Hình thức nhận:</strong> Nhận tại cửa hàng (Click &amp; Collect)</p>
       <p><strong>Showroom nhận máy:</strong> ${escapeHtml(branch?.name || '')} — ${escapeHtml(branch?.address || '')}</p>`
    : `<p><strong>Hình thức nhận:</strong> Giao hàng tận nơi</p>
       <p><strong>Địa chỉ nhận:</strong> ${escapeHtml(order.shippingAddress?.address || order.customerInfo?.address || '')}</p>`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background: #0f172a; padding: 20px 24px; color: #ffffff;">
        <h2 style="margin: 0; font-size: 18px;">TechOne — Xác nhận đặt hàng thành công</h2>
        <p style="margin: 6px 0 0; font-size: 13px; color: #94a3b8;">Mã đơn hàng: <strong style="color: #60a5fa;">${escapeHtml(orderCode)}</strong></p>
      </div>
      <div style="padding: 24px; line-height: 1.6; font-size: 13px;">
        <p>Xin chào <strong>${escapeHtml(order.shippingAddress?.fullName || order.customerInfo?.fullName || 'Quý khách')}</strong>,</p>
        <p>Cảm ơn bạn đã đặt hàng tại TechOne. Dưới đây là thông tin chi tiết đơn hàng của bạn:</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; margin: 16px 0;">
          ${fulfillmentBlock}
          <p style="margin: 4px 0 0;"><strong>Thanh toán:</strong> ${escapeHtml(order.paymentMethod === 'VNPAY' ? 'Thanh toán trực tuyến VNPay' : 'Thanh toán tiền mặt (COD / Tại quầy)')}</p>
        </div>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
          <thead>
            <tr style="border-bottom: 2px solid #e2e8f0; text-align: left; font-size: 12px; color: #64748b;">
              <th style="padding-bottom: 6px;">Sản phẩm</th>
              <th style="padding-bottom: 6px; text-align: right;">Thành tiền</th>
            </tr>
          </thead>
          <tbody>${itemsHtml}</tbody>
          <tfoot>
            <tr>
              <td style="padding-top: 12px; font-weight: bold;">Tổng thanh toán:</td>
              <td style="padding-top: 12px; text-align: right; font-size: 16px; font-weight: bold; color: #2563eb;">${formatVnd(order.totalAmount)}</td>
            </tr>
          </tfoot>
        </table>
        <p style="text-align: center; margin: 24px 0 8px;">
          <a href="${trackingUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: bold; padding: 12px 24px; border-radius: 10px;">
            Tra cứu tiến trình đơn hàng
          </a>
        </p>
      </div>
    </div>
  `;

  return sendMailSafe({
    to,
    subject: `[TechOne] Xác nhận đơn hàng ${orderCode}`,
    text: `Cảm ơn bạn đã đặt đơn ${orderCode} (${formatVnd(order.totalAmount)}). Tra cứu tiến trình tại: ${trackingUrl}`,
    html
  });
}

export async function sendRegisterOtpEmail({ to, fullName, otp }) {
  const safeName = escapeHtml(fullName || 'Quý khách');
  const safeOtp = escapeHtml(otp || '');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 540px; margin: 0 auto; color: #0f172a; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background: #2563eb; padding: 20px 24px; color: #ffffff;">
        <h2 style="margin: 0; font-size: 18px;">TechOne — Mã xác thực đăng ký tài khoản</h2>
      </div>
      <div style="padding: 24px; line-height: 1.6; font-size: 14px;">
        <p>Xin chào <strong>${safeName}</strong>,</p>
        <p>Vui lòng nhập mã OTP 6 chữ số dưới đây để hoàn tất đăng ký tài khoản TechOne của bạn (mã có hiệu lực trong <strong>5 phút</strong>):</p>
        <div style="text-align: center; margin: 24px 0;">
          <span style="display: inline-block; letter-spacing: 8px; font-size: 28px; font-weight: 900; color: #1d4ed8; background: #eff6ff; border: 1px dashed #93c5fd; padding: 14px 24px; border-radius: 12px; font-family: monospace;">
            ${safeOtp}
          </span>
        </div>
        <p style="font-size: 12px; color: #64748b;">Không chia sẻ mã này cho bất kỳ ai. Nếu bạn không thực hiện đăng ký, hãy bỏ qua email này.</p>
      </div>
    </div>
  `;

  return sendMailSafe({
    to,
    subject: `[TechOne] Mã OTP xác thực đăng ký tài khoản: ${otp}`,
    text: `Xin chào ${fullName || 'Quý khách'}, mã OTP xác thực đăng ký TechOne của bạn là: ${otp} (hiệu lực 5 phút).`,
    html
  });
}
