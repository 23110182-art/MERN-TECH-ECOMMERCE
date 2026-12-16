import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { withTransactionIfSupported } from '../../config/transaction.js';
import { AppError } from '../../utils/appError.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { Product } from '../products/product.model.js';
import { User, USER_ROLES } from '../users/user.model.js';
import { Promotion, PromotionRedemption } from './promotion.model.js';

function buildPhoneVariants(rawPhone) {
  const cleaned = String(rawPhone || '').replace(/[\s.-]/g, '').trim();
  if (!cleaned) return [];
  const variants = new Set([cleaned]);
  if (cleaned.startsWith('0') && cleaned.length >= 9) {
    const tail = cleaned.slice(1);
    variants.add(`+84${tail}`);
    variants.add(`84${tail}`);
  } else if (cleaned.startsWith('+84') && cleaned.length >= 11) {
    const tail = cleaned.slice(3);
    variants.add(`0${tail}`);
    variants.add(`84${tail}`);
  } else if (cleaned.startsWith('84') && cleaned.length >= 10) {
    const tail = cleaned.slice(2);
    variants.add(`0${tail}`);
    variants.add(`+84${tail}`);
  }
  return Array.from(variants);
}

const activeDuring = (now) => ({ status: 'ACTIVE', startsAt: { $lte: now }, endsAt: { $gt: now } });
const exhausted = (promotion) => promotion.maxUses !== null && promotion.maxUses !== undefined && promotion.usedCount >= promotion.maxUses;
const priceOf = (sku) => sku.salePrice > 0 ? sku.salePrice : sku.price;
const sameId = (left, right) => left && right && String(left) === String(right);
const matches = (ids = [], id) => ids.length === 0 || ids.some((value) => sameId(value, id));

async function resolveCustomerKey(customerId, phone, session) {
  const user = customerId ? await User.findById(customerId).select('phone').session(session ?? null).lean() : null;
  const digits = String(user?.phone || phone || '').replace(/\D/g, '').replace(/^84(?=\d{9}$)/, '0');
  if (digits.length === 10) return `phone:${crypto.createHash('sha256').update(digits).digest('hex')}`;
  return customerId ? `account:${String(customerId)}` : null;
}

function invalidCoupon(message) {
  return new AppError(message, 400, 'COUPON_NOT_APPLICABLE');
}

function calculateDiscount(promotion, items) {
  const eligibleAmounts = items.map((item) =>
    matches(promotion.skuIds, item.productSkuId) && matches(promotion.categoryIds, item.categoryId)
      ? item.subtotal
      : 0
  );
  const eligibleAmount = eligibleAmounts.reduce((sum, subtotal) => sum + subtotal, 0);
  if (eligibleAmount === 0) return null;
  const discount = promotion.discountType === 'PERCENT'
    ? Math.floor(eligibleAmount * promotion.discountValue / 100)
    : promotion.discountValue;
  const amount = Math.min(eligibleAmount, discount, promotion.maxDiscountAmount ?? Infinity);
  if (amount < 1) return null;
  // Cumulative rounding keeps the frozen line allocations equal to the VND discount on the order.
  let carriedSubtotal = 0;
  let carriedDiscount = 0;
  const lineDiscounts = eligibleAmounts.map((subtotal) => {
    carriedSubtotal += subtotal;
    const nextDiscount = Number(BigInt(amount) * BigInt(carriedSubtotal) / BigInt(eligibleAmount));
    const lineDiscount = nextDiscount - carriedDiscount;
    carriedDiscount = nextDiscount;
    return lineDiscount;
  });
  return { amount, lineDiscounts };
}

async function inTransaction(session, operation) {
  return session ? operation(session) : withTransactionIfSupported(operation);
}

export class PromotionService {
  static async quote({ items, branchId, channel = 'ONLINE', couponCode, customerId, phone, session, allowPrivateRewards = channel !== 'POS' }) {
    const now = new Date();
    const branchFilter = [{ branchIds: { $size: 0 } }];
    if (branchId) branchFilter.push({ branchIds: branchId });
    const activeAutomatic = Promotion.find({
      trigger: 'AUTOMATIC',
      ...activeDuring(now),
      channels: channel,
      $or: branchFilter
    }).sort({ startsAt: 1, _id: 1 }).session(session ?? null).lean();
    const code = couponCode?.trim().toUpperCase();
    const automatic = await activeAutomatic;
    const coupon = code ? await Promotion.findOne({ trigger: 'CODE', code }).session(session ?? null).lean() : null;
    if (code && !coupon) throw invalidCoupon('Mã giảm giá không tồn tại.');
    if (coupon && (coupon.status !== 'ACTIVE' || coupon.startsAt > now || coupon.endsAt <= now)) {
      throw invalidCoupon('Mã giảm giá chưa có hiệu lực hoặc đã hết hạn.');
    }
    if (coupon && (!coupon.channels.includes(channel) || !matches(coupon.branchIds, branchId))) {
      throw invalidCoupon('Mã giảm giá không áp dụng tại chi nhánh hoặc kênh mua hàng này.');
    }
    if (coupon?.ownerCustomerId && !allowPrivateRewards) {
      throw invalidCoupon('Phiếu đổi điểm thành viên được áp dụng khi thanh toán trên website.');
    }
    if (coupon?.ownerCustomerId && !sameId(coupon.ownerCustomerId, customerId)) {
      throw invalidCoupon('Mã đổi thưởng thuộc về tài khoản thành viên khác.');
    }
    if (coupon && exhausted(coupon)) throw invalidCoupon('Mã giảm giá đã hết lượt sử dụng.');

    const candidates = coupon ? [...automatic, coupon] : automatic;
    const categoryLookupIds = candidates.some((promotion) => promotion.categoryIds.length)
      ? [...new Set(items.filter((item) => !item.categoryId).map((item) => String(item.productId)))]
      : [];
    const products = categoryLookupIds.length
      ? await Product.find({ _id: { $in: categoryLookupIds } }).select('categoryId').session(session ?? null).lean()
      : [];
    const categories = new Map(products.map((product) => [String(product._id), product.categoryId]));
    const quoteItems = items.map((item) => ({
      ...item,
      categoryId: item.categoryId || categories.get(String(item.productId)),
      subtotal: Math.round(item.unitPrice * item.quantity)
    }));
    const subtotal = quoteItems.reduce((sum, item) => sum + item.subtotal, 0);
    const customerKey = candidates.some((promotion) => promotion.maxUsesPerCustomer)
      ? await resolveCustomerKey(customerId, phone, session)
      : null;
    const candidatesWithLimit = candidates.filter((promotion) => promotion.maxUsesPerCustomer && customerKey);
    const priorUsage = candidatesWithLimit.length
      ? await PromotionRedemption.aggregate([
        { $match: { promotionId: { $in: candidatesWithLimit.map((promotion) => promotion._id) }, customerKey, status: { $in: ['RESERVED', 'COMMITTED'] } } },
        { $group: { _id: '$promotionId', count: { $sum: 1 } } }
      ]).session(session ?? null)
      : [];
    const counts = new Map(priorUsage.map((row) => [String(row._id), row.count]));
    let best = null;
    for (const promotion of candidates) {
      if (exhausted(promotion) || (promotion.ownerCustomerId && (!allowPrivateRewards || !sameId(promotion.ownerCustomerId, customerId)))) continue;
      let reason;
      if (subtotal < promotion.minOrderAmount) reason = 'Giỏ hàng chưa đạt giá trị tối thiểu của ưu đãi.';
      if (promotion.maxUsesPerCustomer && !customerKey) reason = 'Nhập số điện thoại hoặc đăng nhập để kiểm tra lượt dùng.';
      if (promotion.maxUsesPerCustomer && (counts.get(String(promotion._id)) || 0) >= promotion.maxUsesPerCustomer) {
        reason = 'Khách hàng đã dùng hết lượt của ưu đãi này.';
      }
      const discount = reason ? null : calculateDiscount(promotion, quoteItems);
      if (!discount) {
        if (promotion === coupon) throw invalidCoupon(reason || 'Giỏ hàng không có mặt hàng được áp dụng mã.');
        continue;
      }
      if (!best || discount.amount > best.amount || (discount.amount === best.amount && promotion === coupon)) {
        best = { ...discount, promotion };
      }
    }

    return {
      branchId,
      subtotal,
      discountAmount: best?.amount ?? 0,
      totalAmount: subtotal - (best?.amount ?? 0),
      lineDiscounts: best?.lineDiscounts ?? items.map(() => 0),
      applied: best ? {
        promotionId: best.promotion._id,
        revision: best.promotion.revision,
        name: best.promotion.name,
        code: best.promotion.code,
        trigger: best.promotion.trigger,
        amount: best.amount
      } : null,
      couponMessage: coupon && best?.promotion !== coupon ? 'Đơn đã được áp dụng chương trình tự động có mức giảm cao hơn.' : null
    };
  }

  static async quoteCart(input, actor) {
    const productIds = [...new Set(input.items.map((item) => item.productId))];
    const products = await Product.find({ _id: { $in: productIds }, isActive: true }).select('categoryId skus').lean();
    const byId = new Map(products.map((product) => [String(product._id), product]));
    const items = input.items.map((item) => {
      const product = byId.get(item.productId);
      const sku = product?.skus.find((variant) => sameId(variant._id, item.productSkuId) && variant.isActive !== false);
      if (!sku) throw new AppError('Một mặt hàng trong giỏ hiện không còn được bán.', 400, 'PRODUCT_NOT_AVAILABLE');
      return { ...item, categoryId: product.categoryId, unitPrice: priceOf(sku) };
    });
    let branchId = input.branchId;
    if (input.channel === 'POS') {
      if (![USER_ROLES.STAFF, USER_ROLES.BRANCH_MANAGER, USER_ROLES.SUPER_ADMIN].includes(actor?.role)) {
        throw new AppError('Vui lòng đăng nhập nhân sự để xem giá tại quầy.', 403, 'FORBIDDEN');
      }
      if (actor.role !== USER_ROLES.SUPER_ADMIN) {
        if (!actor.branchId) throw new AppError('Tài khoản nhân sự chưa được gắn chi nhánh.', 403, 'BRANCH_NOT_ASSIGNED');
        branchId = actor.branchId;
      }
    }
    const phoneVariants = input.channel === 'POS' && input.phone ? buildPhoneVariants(input.phone) : [];
    const customerId = phoneVariants.length > 0
      ? (await User.findOne({ phone: { $in: phoneVariants }, role: USER_ROLES.CUSTOMER, isActive: true }).select('_id').lean())?._id
      : actor?.role === USER_ROLES.CUSTOMER ? actor.id : null;
    const quote = await this.quote({ ...input, items, branchId, customerId });
    return { ...quote, applied: quote.applied ? {
      name: quote.applied.name, code: quote.applied.code, trigger: quote.applied.trigger, amount: quote.applied.amount
    } : null };
  }

  static async reserve({ quote, orderId, customerId, phone, session }) {
    if (!quote.applied) return null;
    const { promotionId, revision, amount } = quote.applied;
    return inTransaction(session, async (transaction) => {
      const existing = await PromotionRedemption.findOne({ orderId }).session(transaction);
      if (existing && (existing.status === 'RELEASED' || !sameId(existing.promotionId, promotionId))) {
        throw new AppError('Đơn đã có thông tin ưu đãi khác.', 409, 'PROMOTION_ORDER_CONFLICT');
      }
      if (existing) return existing;
      // This shared write serializes quota checks for a promotion, including concurrent per-customer checks.
      const promotion = await Promotion.findOneAndUpdate({
        _id: promotionId,
        revision,
        ...activeDuring(new Date()),
        $expr: { $or: [{ $eq: ['$maxUses', null] }, { $lt: ['$usedCount', '$maxUses'] }] }
      }, { $inc: { usedCount: 1 } }, { new: true, session: transaction });
      if (!promotion || (promotion.ownerCustomerId && !sameId(promotion.ownerCustomerId, customerId))) {
        throw new AppError('Ưu đãi vừa thay đổi hoặc hết lượt. Vui lòng kiểm tra lại giỏ hàng.', 409, 'PROMOTION_CHANGED');
      }
      const customerKey = await resolveCustomerKey(customerId, phone, transaction);
      if (promotion.maxUsesPerCustomer) {
        const used = customerKey ? await PromotionRedemption.countDocuments({
          promotionId, customerKey, status: { $in: ['RESERVED', 'COMMITTED'] }
        }).session(transaction) : Infinity;
        if (used >= promotion.maxUsesPerCustomer) {
          throw new AppError('Khách hàng đã dùng hết lượt của ưu đãi này.', 409, 'PROMOTION_CUSTOMER_LIMIT');
        }
      }
      const [redemption] = await PromotionRedemption.create([{
        promotionId, orderId, branchId: quote.branchId, customerKey, status: 'RESERVED', amount
      }], { session: transaction });
      return redemption;
    });
  }

  static async commit(orderId, session) {
    return PromotionRedemption.updateOne({ orderId, status: 'RESERVED' }, { $set: { status: 'COMMITTED' } }, { session });
  }

  static async release(orderId, session) {
    const filter = { orderId, status: 'RESERVED' };
    if (!(await PromotionRedemption.exists(filter).session(session ?? null))) return;
    await inTransaction(session, async (transaction) => {
      const redemption = await PromotionRedemption.findOneAndUpdate(filter, { $set: { status: 'RELEASED' } }, { session: transaction });
      if (redemption) await Promotion.updateOne({ _id: redemption.promotionId, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } }, { session: transaction });
    });
  }

  static async releaseVoided(orderId, session) {
    const filter = { orderId, status: { $in: ['RESERVED', 'COMMITTED'] } };
    if (!(await PromotionRedemption.exists(filter).session(session ?? null))) return;
    await inTransaction(session, async (transaction) => {
      const redemption = await PromotionRedemption.findOneAndUpdate(filter, { $set: { status: 'RELEASED' } }, { session: transaction });
      if (redemption) await Promotion.updateOne({ _id: redemption.promotionId, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } }, { session: transaction });
    });
  }

  static async list({ trigger, includePrivate, page, limit }) {
    const filter = {};
    if (trigger) filter.trigger = trigger;
    if (includePrivate !== 'true') filter.ownerCustomerId = { $exists: false };
    const [rawPromotions, total] = await Promise.all([
      Promotion.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Promotion.countDocuments(filter)
    ]);
    const promotions = rawPromotions.map((p) => (p.ownerCustomerId ? { ...p, code: undefined } : p));
    return { promotions, total, page, limit };
  }

  static async activeCampaigns() {
    const campaigns = await Promotion.find({
      ...activeDuring(new Date()),
      trigger: 'AUTOMATIC',
      channels: 'ONLINE',
      ownerCustomerId: { $exists: false },
      $expr: { $or: [{ $eq: ['$maxUses', null] }, { $lt: ['$usedCount', '$maxUses'] }] }
    }).select('name discountType discountValue maxDiscountAmount minOrderAmount endsAt branchIds categoryIds skuIds')
      .sort({ endsAt: 1, _id: 1 }).limit(6).populate('branchIds', 'name').lean();
    return campaigns.map(({ skuIds, categoryIds, branchIds, ...campaign }) => ({
      ...campaign,
      branchNames: branchIds.filter(Boolean).map((branch) => branch.name),
      itemRestricted: skuIds.length > 0 || categoryIds.length > 0
    }));
  }

  static async usage(id, { page, limit }) {
    const filter = { promotionId: id };
    const [redemptions, total, totals] = await Promise.all([
      PromotionRedemption.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
        .populate('orderId', 'orderCode').populate('branchId', 'name').lean(),
      PromotionRedemption.countDocuments(filter),
      PromotionRedemption.aggregate([
        { $match: { promotionId: new mongoose.Types.ObjectId(id) } },
        { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } }
      ])
    ]);
    return { redemptions, total, totals, page, limit };
  }

  static async save(input, actor, id) {
    const sanitized = {
      ...input,
      maxDiscountAmount: input.discountType === 'FIXED' ? null : input.maxDiscountAmount
    };
    let previous;
    let promotion;
    try {
      if (id) {
        previous = await Promotion.findById(id).lean();
        if (!previous) throw new AppError('Không tìm thấy ưu đãi.', 404, 'PROMOTION_NOT_FOUND');
        if (previous.ownerCustomerId) throw new AppError('Phiếu đổi điểm được quản lý trong lịch sử tích điểm.', 403, 'REWARD_MANAGED_BY_LOYALTY');
        if (previous.trigger !== sanitized.trigger || previous.code !== sanitized.code) {
          throw new AppError('Kênh kích hoạt và mã ưu đãi được giữ theo lịch sử. Tạo ưu đãi mới để đổi các giá trị này.', 400, 'PROMOTION_IDENTIFIER_LOCKED');
        }
        if (sanitized.maxUses !== null && sanitized.maxUses < (previous.usedCount || 0)) {
          throw new AppError(`Tổng lượt tối đa (${sanitized.maxUses}) không thể nhỏ hơn số lượt đã sử dụng (${previous.usedCount}).`, 400, 'PROMOTION_MAX_USES_BELOW_USED');
        }
        promotion = await Promotion.findOneAndUpdate(
          { _id: id, revision: previous.revision },
          { $set: sanitized, $inc: { revision: 1 } },
          { new: true, runValidators: true }
        );
        if (!promotion) throw new AppError('Ưu đãi vừa được chỉnh sửa. Tải lại trước khi lưu.', 409, 'PROMOTION_CHANGED');
      } else {
        promotion = await Promotion.create(sanitized);
      }
    } catch (error) {
      if (error.code === 11000) throw new AppError('Mã giảm giá đã tồn tại.', 409, 'COUPON_DUPLICATE');
      throw error;
    }
    await AuditLogService.record({
      actor,
      action: id ? AUDIT_ACTIONS.PROMOTION_UPDATE : AUDIT_ACTIONS.PROMOTION_CREATE,
      target: { model: 'Promotion', entityId: promotion._id, code: promotion.code, name: promotion.name },
      changes: { before: previous, after: promotion.toObject() }
    });
    return promotion;
  }

  static async deleteDraft(id, actor) {
    const promotion = await Promotion.findById(id).lean();
    if (!promotion) throw new AppError('Không tìm thấy ưu đãi.', 404, 'PROMOTION_NOT_FOUND');
    if (promotion.ownerCustomerId) {
      throw new AppError('Không thể xóa phiếu đổi điểm cá nhân từ màn hình ưu đãi.', 403, 'REWARD_MANAGED_BY_LOYALTY');
    }
    if (promotion.status !== 'DRAFT' || (promotion.usedCount || 0) > 0) {
      throw new AppError('Chỉ có thể xóa ưu đãi ở trạng thái Bản nháp (DRAFT) và chưa phát sinh lượt sử dụng.', 409, 'PROMOTION_CANNOT_DELETE');
    }
    const deleted = await Promotion.findOneAndDelete({ _id: id, status: 'DRAFT', usedCount: 0 }).lean();
    if (!deleted) {
      throw new AppError('Ưu đãi vừa thay đổi trạng thái, không thể xóa.', 409, 'PROMOTION_CANNOT_DELETE');
    }
    await AuditLogService.record({
      actor,
      action: AUDIT_ACTIONS.PROMOTION_DELETE,
      target: { model: 'Promotion', entityId: deleted._id, code: deleted.code, name: deleted.name },
      changes: { before: deleted, after: null }
    });
    return { deletedId: deleted._id };
  }
}
