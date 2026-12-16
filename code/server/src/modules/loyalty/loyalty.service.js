import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { AppError } from '../../utils/appError.js';
import { AuditLogService } from '../audit/auditLog.service.js';
import { AUDIT_ACTIONS } from '../audit/auditLog.model.js';
import { Order, ORDER_STATUS, PAYMENT_STATUS } from '../orders/order.model.js';
import { Promotion } from '../promotions/promotion.model.js';
import { User, USER_ROLES } from '../users/user.model.js';
import { LoyaltyAccount, LoyaltyProgram, LoyaltyReward, LOYALTY_DEFAULTS, LOYALTY_PROGRAM_ID } from './loyalty.model.js';

const ELIGIBLE_STATES = [ORDER_STATUS.COMPLETED, ORDER_STATUS.PARTIALLY_RETURNED];
const TRACKED_STATES = [...ELIGIBLE_STATES, ORDER_STATUS.RETURNED, ORDER_STATUS.CANCELLED];
const ORDER_FIELDS = 'customerId branchId orderCode orderStatus paymentStatus totalAmount refundedAmount returnHistory completedAt createdAt updatedAt';
const DAY = 86400000;
const MAX_RETRIES = 8;

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getEffectiveRefunded(order) {
  const grossReturned = (order.returnHistory || []).reduce(
    (sum, rec) => sum + Number(rec.grossRefundAmount || rec.refundAmount || 0),
    0
  );
  return Math.max(Number(order.refundedAmount || 0), grossReturned);
}

function publicProgram(program) {
  if (!program) return { ...LOYALTY_DEFAULTS, startedAt: null };
  const { enabled, spendPerPoint, minOrderAmount, startedAt } = program;
  return { enabled, spendPerPoint, minOrderAmount, startedAt };
}

function publicEntry(entry) {
  const { _id, type, points, balanceAfter, createdAt, orderCode, rewardName, reason, settledByRefundVnd,
    discountAmount, minOrderAmount, voucherCode, voucherExpiresAt, voucherPublishedAt } = entry;
  return {
    _id, type, points, balanceAfter, createdAt, orderCode, rewardName, reason, settledByRefundVnd,
    discountAmount, minOrderAmount, voucherExpiresAt,
    voucherCode: voucherPublishedAt ? voucherCode : undefined
  };
}

function voucherStatus(promotion, entry, now) {
  if (entry.voucherExpiresAt <= now) return 'EXPIRED';
  if (promotion?.suspendedForNegativeBalance) return 'SUSPENDED';
  if (!promotion || promotion.status !== 'ACTIVE') return 'UNAVAILABLE';
  return promotion.usedCount >= promotion.maxUses ? 'RESERVED_OR_USED' : 'AVAILABLE';
}

async function ensureAccount(customerId) {
  try {
    await LoyaltyAccount.updateOne(
      { _id: customerId },
      { $setOnInsert: { balance: 0, version: 0 } },
      { upsert: true, timestamps: false }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
}

function retryError() {
  return new AppError('Điểm đang được cập nhật. Vui lòng thử lại.', 409, 'LOYALTY_RETRY');
}

export class LoyaltyService {
  static async getPublicProgram() {
    const program = await LoyaltyProgram.findById(LOYALTY_PROGRAM_ID).lean();
    return publicProgram(program);
  }

  static async syncNegativeBalanceVouchers(customerId, balanceAfter, previousBalance) {
    const now = new Date();
    if (balanceAfter < 0) {
      const suspended = await Promotion.updateMany(
        {
          ownerCustomerId: customerId,
          status: 'ACTIVE',
          usedCount: 0,
          endsAt: { $gt: now }
        },
        { $set: { status: 'PAUSED', suspendedForNegativeBalance: true } }
      );
      if (suspended.modifiedCount > 0) {
        await AuditLogService.record({
          action: AUDIT_ACTIONS.LOYALTY_VOUCHER_SUSPEND,
          target: { model: 'LoyaltyAccount', entityId: customerId },
          changes: {
            before: { balance: previousBalance },
            after: { balance: balanceAfter, suspendedVouchersCount: suspended.modifiedCount }
          },
          context: { notes: `Tự động tạm khóa ${suspended.modifiedCount} mã đổi thưởng chưa sử dụng do số dư điểm âm` }
        });
      }
    } else if (previousBalance < 0 && balanceAfter >= 0) {
      await Promotion.updateMany(
        {
          ownerCustomerId: customerId,
          status: 'PAUSED',
          suspendedForNegativeBalance: true,
          usedCount: 0,
          endsAt: { $gt: now }
        },
        { $set: { status: 'ACTIVE', suspendedForNegativeBalance: false } }
      );
    }
  }

  static async syncOrder(order, currentProgram) {
    if (!order?.customerId || !order._id) return;
    const program = currentProgram ?? await LoyaltyProgram.findById(LOYALTY_PROGRAM_ID).lean();
    if (!program?.startedAt) return;

    const accrualPath = `accruals.${order._id}`;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
      // Reload the persisted order so a delayed checkout callback cannot undo a refund.
      const current = await Order.findById(order._id).select(ORDER_FIELDS).lean();
      if (!current?.customerId || !TRACKED_STATES.includes(current.orderStatus)) return;
      const account = await LoyaltyAccount.findById(current.customerId)
        .select(`balance version ${accrualPath}`)
        .lean();
      const previousAccrual = account?.accruals?.[String(current._id)];
      const completion = current.completedAt || current.createdAt;
      const policy = previousAccrual || program.policies.findLast((period) =>
        period.startedAt <= completion && (!period.endedAt || period.endedAt > completion));
      if (!policy) return;
      if (previousAccrual?.sourceUpdatedAt > current.updatedAt) return;

      const eligible = current.paymentStatus === PAYMENT_STATUS.PAID && ELIGIBLE_STATES.includes(current.orderStatus);
      const effectiveRefunded = getEffectiveRefunded(current);
      const paidAmount = Math.max(0, (current.totalAmount || 0) - effectiveRefunded);
      const earned = eligible && paidAmount >= policy.minOrderAmount
        ? Math.floor(paidAmount / policy.spendPerPoint)
        : 0;
      const delta = earned - (previousAccrual?.points || 0);
      if (delta === 0) return;
      if (!previousAccrual && !(await User.exists({ _id: current.customerId, role: USER_ROLES.CUSTOMER }))) return;
      if (!account) {
        await ensureAccount(current.customerId);
        continue;
      }

      const balanceAfter = account.balance + delta;
      const result = await LoyaltyAccount.updateOne(
        { _id: current.customerId, version: account.version },
        {
          $inc: { balance: delta, version: 1 },
          $set: {
            [accrualPath]: {
              points: earned,
              spendPerPoint: policy.spendPerPoint,
              minOrderAmount: policy.minOrderAmount,
              sourceUpdatedAt: current.updatedAt
            }
          },
          $push: {
            entries: {
              type: previousAccrual ? 'ADJUST' : 'EARN',
              points: delta,
              balanceAfter,
              orderId: current._id,
              orderCode: current.orderCode,
              branchId: current.branchId,
              createdAt: new Date()
            }
          }
        }
      );
      if (result.modifiedCount === 1) {
        await this.syncNegativeBalanceVouchers(current.customerId, balanceAfter, account.balance);
        return;
      }
    }
    throw retryError();
  }

  /**
   * Cơ chế 2A + 2C chống trục lợi điểm khi khách trả hàng:
   * - 2A: Thu hồi & vô hiệu hóa (PAUSED) các voucher REWARD-* chưa sử dụng, hoàn điểm tương ứng vào ví (không trừ tiền hoàn).
   * - 2C: Nếu vẫn thiếu điểm vì voucher đã sử dụng mua đơn khác -> tính giá trị tiền ưu đãi tương ứng để khấu trừ vào tiền hoàn trả và tất toán nợ điểm về 0.
   */
  static async reclaimForReturn(order, grossRefundAmount, isFullyReturned, actor = null) {
    const empty = { clawbackAmount: 0, clawbackPoints: 0, revokedVoucherCodes: [] };
    if (!order?.customerId || !order._id || grossRefundAmount <= 0) return empty;

    await this.syncOrder(order);

    const customerId = order.customerId?._id || order.customerId;
    const account = await LoyaltyAccount.findById(customerId).lean();
    const previousAccrual = account?.accruals?.[String(order._id)];
    if (!account || !previousAccrual || previousAccrual.points <= 0) return empty;

    const alreadyRefunded = getEffectiveRefunded(order);
    const projectedRefunded = alreadyRefunded + Number(grossRefundAmount || 0);
    const projectedPaid = Math.max(0, Number(order.totalAmount || 0) - projectedRefunded);
    const projectedEarned = !isFullyReturned && projectedPaid >= previousAccrual.minOrderAmount
      ? Math.floor(projectedPaid / previousAccrual.spendPerPoint)
      : 0;
    const pointsToReclaim = Math.max(0, previousAccrual.points - projectedEarned);
    if (pointsToReclaim <= 0) return empty;

    let deficit = Math.max(0, pointsToReclaim - Number(account.balance || 0));
    if (deficit <= 0) return empty;

    const now = new Date();
    const redeemEntries = [...(account.entries || [])]
      .filter((e) => e.type === 'REDEEM' && e.voucherCode)
      .reverse();
    const allCodes = redeemEntries.map((e) => e.voucherCode);
    const promos = allCodes.length
      ? await Promotion.find({ ownerCustomerId: customerId, code: { $in: allCodes } }).lean()
      : [];
    const promoByCode = new Map(promos.map((p) => [p.code, p]));

    const revokedVoucherCodes = [];

    // Bước 2A: Thu hồi voucher chưa sử dụng trước (hoàn điểm vào ví, không trừ tiền hoàn)
    for (const entry of redeemEntries) {
      if (deficit <= 0) break;
      const promo = promoByCode.get(entry.voucherCode);
      if (!promo || promo.status !== 'ACTIVE' || (promo.usedCount || 0) > 0 || promo.endsAt <= now) {
        continue;
      }
      const paused = await Promotion.findOneAndUpdate(
        { _id: promo._id, status: 'ACTIVE', usedCount: 0 },
        { $set: { status: 'PAUSED', suspendedForNegativeBalance: false } },
        { new: true }
      ).lean();
      if (!paused) continue;

      const recoveredPts = Math.abs(Number(entry.points || 0));
      if (recoveredPts > 0) {
        await this.applyPointAdjustment(customerId, recoveredPts, {
          orderId: order._id,
          orderCode: order.orderCode,
          branchId: order.branchId,
          actorId: actor?.id || actor?._id || null,
          voucherCode: promo.code,
          reason: `Thu hồi phiếu đổi thưởng chưa sử dụng (${promo.code}) khi trả đơn ${order.orderCode}`
        });
        await AuditLogService.record({
          actor: actor ? { ...actor, branchId: order.branchId } : { branchId: order.branchId },
          action: AUDIT_ACTIONS.LOYALTY_VOUCHER_SUSPEND,
          target: { model: 'Promotion', entityId: promo._id, code: promo.code, name: promo.name },
          changes: { before: { status: 'ACTIVE' }, after: { status: 'PAUSED', recoveredPoints: recoveredPts } },
          context: { reason: `Thu hồi phiếu chưa sử dụng do trả đơn ${order.orderCode}` }
        });
        revokedVoucherCodes.push(promo.code);
        deficit = Math.max(0, deficit - recoveredPts);
      }
    }

    // Bước 2C: Nếu vẫn thiếu điểm (do voucher đã sử dụng) -> khấu trừ tiền tương ứng vào khoản hoàn trả
    let clawbackAmount = 0;
    let clawbackPoints = 0;
    if (deficit > 0) {
      let remaining = deficit;
      const entryUpdates = [];

      const usedEntries = redeemEntries.filter((entry) => {
        const promo = promoByCode.get(entry.voucherCode);
        const totalEntryPts = Math.abs(Number(entry.points || 0));
        const alreadyClawed = Number(entry.clawedBackPoints || 0);
        return promo && (promo.usedCount || 0) > 0 && totalEntryPts > alreadyClawed;
      });

      for (const entry of usedEntries) {
        if (remaining <= 0) break;
        const totalEntryPts = Math.abs(Number(entry.points || 0));
        const availablePts = totalEntryPts - Number(entry.clawedBackPoints || 0);
        const takePts = Math.min(remaining, availablePts);
        const vndValue = Math.round((Number(entry.discountAmount || 0) * takePts) / totalEntryPts);
        clawbackAmount += vndValue;
        remaining -= takePts;
        entryUpdates.push({ entryId: entry._id, addClawed: takePts });
      }

      if (remaining > 0) {
        const otherEntries = redeemEntries.filter((entry) => {
          const totalEntryPts = Math.abs(Number(entry.points || 0));
          const alreadyClawed = Number(entry.clawedBackPoints || 0);
          return !entryUpdates.some((u) => String(u.entryId) === String(entry._id)) && totalEntryPts > alreadyClawed;
        });
        for (const entry of otherEntries) {
          if (remaining <= 0) break;
          const totalEntryPts = Math.abs(Number(entry.points || 0));
          const availablePts = totalEntryPts - Number(entry.clawedBackPoints || 0);
          const takePts = Math.min(remaining, availablePts);
          const vndValue = Math.round((Number(entry.discountAmount || 0) * takePts) / totalEntryPts);
          clawbackAmount += vndValue;
          remaining -= takePts;
          entryUpdates.push({ entryId: entry._id, addClawed: takePts });
        }
      }

      clawbackAmount = Math.min(Number(grossRefundAmount), Math.max(0, clawbackAmount));
      if (clawbackAmount > 0) {
        clawbackPoints = deficit;
        for (const upd of entryUpdates) {
          await LoyaltyAccount.updateOne(
            { _id: customerId, 'entries._id': upd.entryId },
            { $inc: { 'entries.$.clawedBackPoints': upd.addClawed } }
          );
        }
        await this.applyPointAdjustment(customerId, clawbackPoints, {
          orderId: order._id,
          orderCode: order.orderCode,
          branchId: order.branchId,
          actorId: actor?.id || actor?._id || null,
          settledByRefundVnd: clawbackAmount,
          reason: `Khấu trừ ${clawbackAmount.toLocaleString('vi-VN')} ₫ vào tiền hoàn đơn ${order.orderCode} để tất toán ${clawbackPoints} điểm đã tiêu`
        });
      }
    }

    return { clawbackAmount, clawbackPoints, revokedVoucherCodes };
  }

  static async applyPointAdjustment(customerId, pointsDelta, meta = {}) {
    await ensureAccount(customerId);
    for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
      const account = await LoyaltyAccount.findById(customerId).select('balance version').lean();
      if (!account) {
        await ensureAccount(customerId);
        continue;
      }
      const balanceAfter = account.balance + pointsDelta;
      const result = await LoyaltyAccount.updateOne(
        { _id: customerId, version: account.version },
        {
          $inc: { balance: pointsDelta, version: 1 },
          $push: {
            entries: {
              type: 'ADJUST',
              points: pointsDelta,
              balanceAfter,
              createdAt: new Date(),
              ...meta
            }
          }
        }
      );
      if (result.modifiedCount === 1) {
        await this.syncNegativeBalanceVouchers(customerId, balanceAfter, account.balance);
        return { balanceBefore: account.balance, balanceAfter };
      }
    }
    throw retryError();
  }

  static async reconcile(customerId, program) {
    if (!program?.startedAt) return;
    const account = await LoyaltyAccount.findById(customerId).select('reconciledAt').lean();
    const previous = account?.reconciledAt || program.startedAt;
    const startedAt = new Date(Math.max(program.startedAt.getTime(), previous.getTime() - 1000));
    // The overlap covers equal timestamps and state changes made while the cursor is open.
    const upperBound = new Date();
    const orders = Order.find({
      customerId,
      orderStatus: { $in: TRACKED_STATES },
      updatedAt: { $gte: startedAt, $lte: upperBound }
    }).select('customerId').lean().cursor();
    for await (const order of orders) {
      await this.syncOrder(order, program);
    }
    await ensureAccount(customerId);
    await LoyaltyAccount.updateOne({ _id: customerId }, { $max: { reconciledAt: upperBound } }, { timestamps: false });
  }

  static async getWallet(customerId, { page, limit }) {
    const program = await LoyaltyProgram.findById(LOYALTY_PROGRAM_ID).lean();
    await this.reconcile(customerId, program);

    // Tự sửa mọi entry REDEEM chưa kịp publish trên toàn tài khoản (không chỉ giới hạn trang hiện tại)
    const now = new Date();
    const pendingDoc = await LoyaltyAccount.findById(customerId).select('entries').lean();
    const unpublishedRedeems = (pendingDoc?.entries || []).filter(
      (entry) => entry.type === 'REDEEM' && !entry.voucherPublishedAt
    );
    for (const entry of unpublishedRedeems) {
      if (entry.voucherExpiresAt > now) {
        await this.publishVoucher(customerId, entry);
      } else {
        // Nếu voucher chưa từng publish mà đã quá hạn -> tự động hoàn điểm chống mất điểm oan
        const marked = await LoyaltyAccount.updateOne(
          { _id: customerId, entries: { $elemMatch: { _id: entry._id, voucherPublishedAt: { $exists: false } } } },
          { $set: { 'entries.$.voucherPublishedAt': entry.voucherExpiresAt } }
        );
        if (marked.modifiedCount === 1) {
          await this.applyPointAdjustment(customerId, Math.abs(Number(entry.points || 0)), {
            reason: `Hoàn điểm tự động do phiếu đổi thưởng (${entry.rewardName}) gặp lỗi phát hành`
          });
        }
      }
    }

    const [wallet] = await LoyaltyAccount.aggregate([
      { $match: { _id: new mongoose.Types.ObjectId(customerId) } },
      {
        $project: {
          balance: 1,
          entries: { $slice: [{ $reverseArray: '$entries' }, (page - 1) * limit, limit] },
          total: { $size: '$entries' }
        }
      }
    ]);
    const rewards = program?.enabled ? await LoyaltyReward.find({ enabled: true }).sort({ pointsCost: 1 }).lean() : [];

    const entries = wallet?.entries || [];
    const codes = entries.filter((entry) => entry.voucherPublishedAt && entry.voucherCode).map((entry) => entry.voucherCode);
    const promotions = codes.length
      ? await Promotion.find({ code: { $in: codes }, ownerCustomerId: customerId })
          .select('code status usedCount maxUses suspendedForNegativeBalance').lean()
      : [];
    const promotionsByCode = new Map(promotions.map((promotion) => [promotion.code, promotion]));
    return {
      program: publicProgram(program),
      balance: wallet?.balance || 0,
      rewards,
      entries: entries.map((entry) => ({
        ...publicEntry(entry),
        voucherStatus: entry.type === 'REDEEM' ? voucherStatus(promotionsByCode.get(entry.voucherCode), entry, now) : undefined
      })),
      total: wallet?.total || 0
    };
  }

  static async publishVoucher(customerId, entry) {
    if (entry.voucherPublishedAt) return;
    if (entry.voucherExpiresAt <= new Date()) {
      throw new AppError('Mã ưu đãi của lần đổi này đã hết hạn.', 409, 'LOYALTY_VOUCHER_EXPIRED');
    }

    const identity = { code: entry.voucherCode, ownerCustomerId: customerId };
    try {
      await Promotion.updateOne(
        identity,
        {
          $setOnInsert: {
            ...identity,
            name: entry.rewardName,
            trigger: 'CODE',
            status: 'ACTIVE',
            discountType: 'FIXED',
            discountValue: entry.discountAmount,
            channels: ['ONLINE'],
            maxUses: 1,
            maxUsesPerCustomer: 1,
            minOrderAmount: entry.minOrderAmount,
            startsAt: entry.createdAt,
            endsAt: entry.voucherExpiresAt
          }
        },
        { upsert: true, runValidators: true, setDefaultsOnInsert: true }
      );
    } catch (error) {
      if (error.code !== 11000 || !(await Promotion.exists(identity))) throw error;
    }
    entry.voucherPublishedAt = new Date();
    await LoyaltyAccount.updateOne(
      { _id: customerId, 'entries._id': entry._id },
      { $set: { 'entries.$.voucherPublishedAt': entry.voucherPublishedAt } }
    );
  }

  static async redeem(customerId, { rewardId, requestId }) {
    const prior = await LoyaltyAccount.findById(customerId).select({
      entries: { $elemMatch: { requestId } }
    }).lean();
    const previous = prior?.entries?.[0];
    if (previous) {
      if (String(previous.rewardId) !== rewardId) {
        throw new AppError('Mã yêu cầu đã dùng cho một phần thưởng khác.', 409, 'LOYALTY_REQUEST_CONFLICT');
      }
      await this.publishVoucher(customerId, previous);
      return publicEntry(previous);
    }

    const program = await LoyaltyProgram.findById(LOYALTY_PROGRAM_ID).lean();
    if (!program?.enabled) {
      throw new AppError('Chương trình tích điểm đang tạm dừng đổi thưởng.', 409, 'LOYALTY_DISABLED');
    }
    const reward = await LoyaltyReward.findOne({ _id: rewardId, enabled: true }).lean();
    if (!reward) {
      throw new AppError('Phần thưởng không còn khả dụng.', 404, 'LOYALTY_REWARD_NOT_FOUND');
    }
    await this.reconcile(customerId, program);

    for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
      const account = await LoyaltyAccount.findById(customerId).select({
        balance: 1, version: 1, entries: { $elemMatch: { requestId } }
      }).lean();
      if (account.entries?.length) {
        const entry = account.entries[0];
        if (String(entry.rewardId) !== rewardId) {
          throw new AppError('Mã yêu cầu đã dùng cho một phần thưởng khác.', 409, 'LOYALTY_REQUEST_CONFLICT');
        }
        await this.publishVoucher(customerId, entry);
        return publicEntry(entry);
      }
      if (account.balance < reward.pointsCost) {
        throw new AppError('Số dư điểm chưa đủ để đổi phần thưởng này.', 409, 'LOYALTY_INSUFFICIENT_POINTS');
      }

      const entry = {
        _id: new mongoose.Types.ObjectId(),
        type: 'REDEEM',
        points: -reward.pointsCost,
        balanceAfter: account.balance - reward.pointsCost,
        createdAt: new Date(),
        requestId,
        rewardId: reward._id,
        rewardName: reward.name,
        discountAmount: reward.discountAmount,
        minOrderAmount: reward.minOrderAmount,
        voucherCode: `REWARD-${randomBytes(12).toString('hex').toUpperCase()}`,
        voucherExpiresAt: new Date(Date.now() + reward.validityDays * DAY)
      };
      const result = await LoyaltyAccount.updateOne(
        { _id: customerId, version: account.version, balance: { $gte: reward.pointsCost } },
        { $inc: { balance: -reward.pointsCost, version: 1 }, $push: { entries: entry } }
      );
      if (result.modifiedCount !== 1) continue;

      await this.publishVoucher(customerId, entry);
      return publicEntry(entry);
    }
    throw retryError();
  }

  static async listAdmin() {
    const [program, rewards] = await Promise.all([
      LoyaltyProgram.findById(LOYALTY_PROGRAM_ID).lean(),
      LoyaltyReward.find().sort({ createdAt: -1 }).lean()
    ]);
    return { program: publicProgram(program), rewards };
  }

  static async updateProgram(input, actor) {
    let program = await LoyaltyProgram.findById(LOYALTY_PROGRAM_ID);
    if (!program) {
      program = new LoyaltyProgram({ ...LOYALTY_DEFAULTS });
    }
    const before = publicProgram(program);
    const now = new Date();
    const rulesChanged = ['minOrderAmount', 'spendPerPoint'].some((key) => program[key] !== input[key]);
    if (program.enabled && (rulesChanged || !input.enabled)) {
      const lastPolicy = program.policies.at(-1);
      if (lastPolicy) lastPolicy.endedAt = now;
    }
    if (input.enabled && (!program.enabled || rulesChanged)) {
      program.startedAt ??= now;
      program.policies.push({
        startedAt: now,
        spendPerPoint: input.spendPerPoint,
        minOrderAmount: input.minOrderAmount
      });
    }
    program.set(input);
    try {
      await program.save();
    } catch (error) {
      if (error.name === 'VersionError' || error.code === 11000) throw retryError();
      throw error;
    }
    const updated = publicProgram(program);
    await AuditLogService.record({
      actor, action: AUDIT_ACTIONS.LOYALTY_PROGRAM_UPDATE,
      target: { model: 'LoyaltyProgram', code: LOYALTY_PROGRAM_ID },
      changes: { before, after: updated }
    });
    return updated;
  }

  static async saveReward(id, input, actor) {
    const previous = id ? await LoyaltyReward.findById(id).lean() : null;
    if (id && !previous) {
      throw new AppError('Không tìm thấy phần thưởng.', 404, 'LOYALTY_REWARD_NOT_FOUND');
    }
    const reward = id
      ? await LoyaltyReward.findByIdAndUpdate(id, input, { new: true, runValidators: true }).lean()
      : (await LoyaltyReward.create(input)).toObject();
    await AuditLogService.record({
      actor, action: AUDIT_ACTIONS.LOYALTY_REWARD_UPSERT,
      target: { model: 'LoyaltyReward', entityId: reward._id, name: reward.name },
      changes: { before: previous, after: reward }
    });
    return reward;
  }

  static async deleteReward(id, actor) {
    const reward = await LoyaltyReward.findById(id).lean();
    if (!reward) {
      throw new AppError('Không tìm thấy phần thưởng.', 404, 'LOYALTY_REWARD_NOT_FOUND');
    }
    const wasRedeemed = await LoyaltyAccount.exists({ 'entries.rewardId': reward._id });
    if (wasRedeemed) {
      throw new AppError('Phần thưởng này đã có lịch sử đổi điểm. Hãy tắt "Cho phép khách đổi" thay vì xóa.', 409, 'LOYALTY_REWARD_IN_USE');
    }
    await LoyaltyReward.deleteOne({ _id: reward._id });
    await AuditLogService.record({
      actor,
      action: AUDIT_ACTIONS.LOYALTY_REWARD_UPSERT,
      target: { model: 'LoyaltyReward', entityId: reward._id, name: reward.name },
      changes: { before: reward, after: null },
      context: { notes: 'Xóa phần thưởng chưa phát sinh đổi điểm' }
    });
    return { deletedId: reward._id };
  }

  static async listAccounts({ search, negativeOnly, page = 1, limit = 20 } = {}) {
    const accountFilter = {};
    if (negativeOnly === 'true') {
      accountFilter.balance = { $lt: 0 };
    }
    if (search && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      const matchedUsers = await User.find({
        role: USER_ROLES.CUSTOMER,
        $or: [{ fullName: regex }, { phone: regex }, { email: regex }]
      }).select('_id').lean();
      accountFilter._id = { $in: matchedUsers.map((u) => u._id) };
    }

    const [accounts, total, summaryAgg] = await Promise.all([
      LoyaltyAccount.find(accountFilter)
        .select('balance updatedAt entries')
        .sort({ balance: 1, updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      LoyaltyAccount.countDocuments(accountFilter),
      LoyaltyAccount.aggregate([
        {
          $group: {
            _id: null,
            totalOutstandingPoints: { $sum: { $max: ['$balance', 0] } },
            totalNegativePoints: { $sum: { $min: ['$balance', 0] } },
            negativeAccountsCount: { $sum: { $cond: [{ $lt: ['$balance', 0] }, 1, 0] } },
            totalAccounts: { $sum: 1 }
          }
        }
      ])
    ]);

    const userIds = accounts.map((a) => a._id);
    const users = userIds.length
      ? await User.find({ _id: { $in: userIds } }).select('fullName email phone').lean()
      : [];
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    return {
      accounts: accounts.map((acc) => {
        const user = userMap.get(String(acc._id));
        const recentEntries = (acc.entries || []).slice(-5).reverse().map(publicEntry);
        return {
          customerId: acc._id,
          fullName: user?.fullName || 'Khách hàng',
          email: user?.email || '',
          phone: user?.phone || '',
          balance: acc.balance,
          entriesCount: acc.entries?.length || 0,
          recentEntries,
          updatedAt: acc.updatedAt
        };
      }),
      summary: summaryAgg[0] || {
        totalOutstandingPoints: 0,
        totalNegativePoints: 0,
        negativeAccountsCount: 0,
        totalAccounts: 0
      },
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
    };
  }

  static async adjustPoints(customerId, { points, reason }, actor) {
    const customer = await User.findOne({ _id: customerId, role: USER_ROLES.CUSTOMER }).select('fullName email phone').lean();
    if (!customer) {
      throw new AppError('Không tìm thấy tài khoản khách hàng thành viên.', 404, 'CUSTOMER_NOT_FOUND');
    }
    const { balanceBefore, balanceAfter } = await this.applyPointAdjustment(customer._id, points, {
      actorId: actor.id || actor._id,
      reason
    });
    await AuditLogService.record({
      actor,
      action: AUDIT_ACTIONS.LOYALTY_MANUAL_ADJUST,
      target: { model: 'LoyaltyAccount', entityId: customer._id, code: customer.phone, name: customer.fullName },
      changes: { before: { balance: balanceBefore }, after: { balance: balanceAfter, delta: points } },
      context: { reason }
    });
    return { customerId: customer._id, balanceBefore, balanceAfter, delta: points };
  }
}
