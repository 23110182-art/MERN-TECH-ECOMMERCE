import crypto from 'crypto';
import { WarrantyTicket, WARRANTY_STATUS } from './warranty.model.js';
import { Serial, SERIAL_STATUS } from '../serials/serial.model.js';
import { Order } from '../orders/order.model.js';
import { OrderService } from '../orders/order.service.js';
import { User, USER_ROLES } from '../users/user.model.js';
import { Branch } from '../branches/branch.model.js';
import {
  Complaint,
  COMPLAINT_REQUEST_TYPES,
  COMPLAINT_STATUS
} from '../complaints/complaint.model.js';
import { PosShiftService } from '../shifts/posShift.service.js';
import { VOUCHER_TYPES } from '../shifts/posShift.model.js';
import { AppError } from '../../utils/appError.js';

export class WarrantyService {
  /**
   * Kiểm tra quyền thao tác đúng chi nhánh (trừ SUPER_ADMIN)
   */
  static assertBranchScope(doc, currentUser) {
    if (
      currentUser &&
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      currentUser.branchId &&
      doc?.branchId &&
      doc.branchId.toString() !== currentUser.branchId.toString()
    ) {
      throw new AppError(
        'Bạn không có quyền thao tác dữ liệu bảo hành của chi nhánh khác.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }
  }

  /**
   * Bổ sung thông tin hạn bảo hành từ Serial cho danh sách/chi tiết phiếu RMA
   */
  static async enrichTicketsWithSerialMeta(ticketsOrTicket) {
    const isArray = Array.isArray(ticketsOrTicket);
    const list = isArray ? ticketsOrTicket : ticketsOrTicket ? [ticketsOrTicket] : [];
    if (list.length === 0) return ticketsOrTicket;

    const serialNumbers = [...new Set(list.map((t) => t.serialNumber).filter(Boolean))];
    const serialDocs = await Serial.find({ serialNumber: { $in: serialNumbers } })
      .select('serialNumber warrantyEndDate status')
      .lean();
    const serialMap = new Map(serialDocs.map((s) => [s.serialNumber, s]));
    const now = new Date();

    const enriched = list.map((t) => {
      const serialMeta = serialMap.get(t.serialNumber);
      const warrantyEndDate = serialMeta?.warrantyEndDate || null;
      const isSerialExpired = Boolean(warrantyEndDate && new Date(warrantyEndDate) < now);
      return {
        ...t,
        serialWarrantyEndDate: warrantyEndDate,
        isSerialExpired
      };
    });

    return isArray ? enriched : enriched[0];
  }
  /**
   * Sinh mã phiếu tiếp nhận bảo hành duy nhất dạng RMA-YYYYMMDD-XXXX
   */
  static generateTicketCode() {
    const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomHex = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `RMA-${todayStr}-${randomHex}`;
  }

  /**
   * Tạo phiếu tiếp nhận bảo hành thiết bị
   * Quyền: STAFF, BRANCH_MANAGER, SUPER_ADMIN
   */
  static async createTicket(payload, currentUser) {
    const {
      serialNumber,
      issueDescription,
      customerInfo,
      appearanceCondition,
      devicePassword,
      powerStatus,
      sealStatus,
      dataBackupAcknowledged,
      accessories,
      estimatedReturnDate,
      notes
    } = payload;
    const cleanSerial = serialNumber.trim().toUpperCase();

    // 1. Kiểm tra Serial/IMEI có tồn tại không
    const serial = await Serial.findOne({ serialNumber: cleanSerial });
    if (!serial) {
      throw new AppError('Không tìm thấy mã Serial/IMEI trong hệ thống.', 404, 'SERIAL_NOT_FOUND');
    }

    // 2. Kiểm tra Serial đã được bán chưa
    if (serial.status !== SERIAL_STATUS.SOLD && serial.status !== SERIAL_STATUS.WARRANTY) {
      throw new AppError(
        `Mã Serial/IMEI chưa được xuất bán (Hiện tại: ${serial.status}), không đủ điều kiện tiếp nhận bảo hành.`,
        400,
        'SERIAL_NOT_SOLD'
      );
    }

    // 2b. Chặn tạo trùng phiếu RMA đang mở cho cùng một Serial
    const existingActive = await WarrantyTicket.findOne({
      serialNumber: cleanSerial,
      status: { $nin: [WARRANTY_STATUS.RETURNED, WARRANTY_STATUS.CANCELLED] }
    })
      .select('ticketCode status')
      .lean();
    if (existingActive) {
      throw new AppError(
        `Thiết bị Serial ${cleanSerial} đang có phiếu bảo hành ${existingActive.ticketCode} chưa hoàn tất.`,
        400,
        'ACTIVE_WARRANTY_TICKET_EXISTS'
      );
    }

    // 3. Sinh mã ticketCode không trùng lặp
    let ticketCode;
    let isCodeUnique = false;
    while (!isCodeUnique) {
      ticketCode = this.generateTicketCode();
      const existing = await WarrantyTicket.findOne({ ticketCode }).lean();
      if (!existing) isCodeUnique = true;
    }

    // 4. Xác định chi nhánh tiếp nhận
    const branchId = currentUser.branchId || currentUser.scopedBranchId || payload.branchId || serial.branchId;

    // 5. Xác định khách hàng (từ số điện thoại gửi lên hoặc từ đơn hàng gốc của Serial)
    let customerId = null;
    const phone = customerInfo?.phone?.trim();
    if (phone) {
      const phoneVariants = OrderService.buildPhoneVariants(phone);
      const foundUser =
        phoneVariants.length > 0
          ? await User.findOne({ phone: { $in: phoneVariants } }).lean()
          : null;
      if (foundUser) customerId = foundUser._id;
    }

    if (!customerId && serial.orderId) {
      const order = await Order.findById(serial.orderId).lean();
      if (order?.customerId) customerId = order.customerId;
    }

    // 5b. Tìm các yêu cầu bảo hành Online (Complaint) đang OPEN cho Serial này (xuyên chi nhánh)
    const openOnlineRequests = await Complaint.find({
      requestType: COMPLAINT_REQUEST_TYPES.WARRANTY_REQUEST,
      serialNumber: cleanSerial,
      status: COMPLAINT_STATUS.OPEN
    })
      .select('_id')
      .lean();

    // 6. Tạo bản ghi WarrantyTicket với trạng thái RECEIVED
    const ticket = await WarrantyTicket.create({
      ticketCode,
      serialNumber: cleanSerial,
      productId: serial.productId,
      customerId,
      customerInfo: {
        fullName: customerInfo?.fullName || '',
        phone: customerInfo?.phone || '',
        address: customerInfo?.address || ''
      },
      branchId,
      sourceComplaintId: openOnlineRequests[0]?._id || null,
      staffId: currentUser._id || currentUser.id,
      issueDescription,
      appearanceCondition: appearanceCondition || '',
      devicePassword: devicePassword || '',
      powerStatus: powerStatus || 'Hoạt động / Lên nguồn bình thường',
      sealStatus: sealStatus || 'Tem nguyên vẹn, không dấu hiệu ẩm/nước',
      dataBackupAcknowledged: Boolean(dataBackupAcknowledged),
      accessories: Array.isArray(accessories) ? accessories : [],
      estimatedReturnDate: estimatedReturnDate || '',
      status: WARRANTY_STATUS.RECEIVED,
      notes: notes || ''
    });

    // 7. Chuyển trạng thái Serial sang WARRANTY (giữ nguyên branchId bán hàng gốc trên Serial)
    await Serial.updateOne({ _id: serial._id }, { status: SERIAL_STATUS.WARRANTY });

    // 7b. Đồng bộ tự động các yêu cầu bảo hành Online sang trạng thái INVESTIGATING
    if (openOnlineRequests.length > 0) {
      const branchDoc = await Branch.findById(branchId).select('name branchCode').lean();
      const branchLabel = branchDoc?.name || 'chi nhánh tiếp nhận';
      await Complaint.updateMany(
        { _id: { $in: openOnlineRequests.map((c) => c._id) } },
        {
          $set: {
            warrantyTicketId: ticket._id,
            status: COMPLAINT_STATUS.INVESTIGATING,
            resolutionNote: `Đã tiếp nhận phiếu bảo hành ${ticketCode} tại ${branchLabel}`
          }
        }
      );
    }

    const populatedTicket = await WarrantyTicket.findById(ticket._id)
      .populate('productId', 'name slug images brand')
      .populate('branchId', 'name branchCode')
      .populate('staffId', 'fullName email')
      .lean();

    return this.enrichTicketsWithSerialMeta(populatedTicket || ticket.toObject());
  }

  /**
   * Lấy hàng chờ Yêu cầu bảo hành Online (Complaint loại WARRANTY_REQUEST đang OPEN)
   */
  static async getOnlineRequests(query = {}, currentUser) {
    const filter = {
      requestType: COMPLAINT_REQUEST_TYPES.WARRANTY_REQUEST,
      status: COMPLAINT_STATUS.OPEN,
      warrantyTicketId: null
    };

    if (currentUser && currentUser.role !== USER_ROLES.SUPER_ADMIN && currentUser.branchId) {
      filter.branchId = currentUser.branchId;
    } else if (query.branchId) {
      filter.branchId = query.branchId;
    }

    if (query.search && query.search.trim()) {
      const regex = new RegExp(query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { complaintCode: regex },
        { serialNumber: regex },
        { 'customerInfo.fullName': regex },
        { 'customerInfo.phone': regex },
        { description: regex }
      ];
    }

    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.max(1, Math.min(200, parseInt(query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const [total, requests] = await Promise.all([
      Complaint.countDocuments(filter),
      Complaint.find(filter)
        .populate('branchId', 'name branchCode')
        .populate('orderId', 'orderCode')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    return {
      requests,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  }

  /**
   * Đóng/hủy yêu cầu bảo hành Online khi khách không mang máy đến hoặc yêu cầu không hợp lệ
   */
  static async dismissOnlineRequest(complaintId, payload, currentUser) {
    const complaint = await Complaint.findById(complaintId);
    if (!complaint) {
      throw new AppError('Không tìm thấy yêu cầu bảo hành online.', 404, 'COMPLAINT_NOT_FOUND');
    }

    this.assertBranchScope(complaint, currentUser);

    if (
      complaint.requestType !== COMPLAINT_REQUEST_TYPES.WARRANTY_REQUEST ||
      complaint.status !== COMPLAINT_STATUS.OPEN
    ) {
      throw new AppError('Chỉ có thể đóng yêu cầu bảo hành online đang ở trạng thái OPEN.', 400, 'INVALID_COMPLAINT_STATE');
    }

    complaint.status = COMPLAINT_STATUS.CLOSED;
    complaint.resolutionNote = payload.reason;
    complaint.resolvedAt = new Date();
    await complaint.save();

    return complaint.toObject();
  }

  /**
   * Tra cứu danh sách phiếu bảo hành có lọc và phân trang
   */
  static async getTickets(query = {}, currentUser) {
    const filter = {};
    if (currentUser && currentUser.role !== USER_ROLES.SUPER_ADMIN && currentUser.branchId) {
      filter.branchId = currentUser.branchId;
    } else if (query.branchId) {
      filter.branchId = query.branchId;
    }
    if (query.status) filter.status = query.status;
    if (query.serialNumber) filter.serialNumber = query.serialNumber.trim().toUpperCase();
    if (query.ticketCode) filter.ticketCode = query.ticketCode.trim().toUpperCase();

    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.max(1, Math.min(200, parseInt(query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const [total, tickets] = await Promise.all([
      WarrantyTicket.countDocuments(filter),
      WarrantyTicket.find(filter)
        .populate('productId', 'name slug images brand')
        .populate('branchId', 'name branchCode')
        .populate('staffId', 'fullName email')
        .populate('customerId', 'fullName phone email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    const enrichedTickets = await this.enrichTicketsWithSerialMeta(tickets);

    return {
      tickets: enrichedTickets,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    };
  }

  /**
   * Cập nhật trạng thái phiếu bảo hành (RECEIVED -> PROCESSING -> COMPLETED -> RETURNED)
   * Khi chuyển sang RETURNED, Serial của thiết bị tự động khôi phục về trạng thái SOLD
   */
  static async updateTicketStatus(ticketId, payload, currentUser) {
    const ticket = await WarrantyTicket.findById(ticketId);
    if (!ticket) {
      throw new AppError('Không tìm thấy phiếu bảo hành yêu cầu.', 404, 'WARRANTY_TICKET_NOT_FOUND');
    }

    if (
      currentUser &&
      currentUser.role !== USER_ROLES.SUPER_ADMIN &&
      currentUser.branchId &&
      ticket.branchId.toString() !== currentUser.branchId.toString()
    ) {
      throw new AppError(
        'Bạn không có quyền cập nhật phiếu bảo hành của chi nhánh khác.',
        403,
        'CROSS_BRANCH_ACCESS_DENIED'
      );
    }

    ticket.status = payload.status;
    if (payload.notes !== undefined) {
      ticket.notes = payload.notes;
    }
    await ticket.save();

    if ([WARRANTY_STATUS.RETURNED, WARRANTY_STATUS.CANCELLED].includes(payload.status)) {
      await Serial.updateOne(
        { serialNumber: ticket.serialNumber },
        { status: SERIAL_STATUS.SOLD }
      );
    } else {
      await Serial.updateOne(
        { serialNumber: ticket.serialNumber },
        { status: SERIAL_STATUS.WARRANTY }
      );
    }

    const populated = await WarrantyTicket.findById(ticket._id)
      .populate('productId', 'name slug images brand')
      .populate('branchId', 'name branchCode')
      .populate('staffId', 'fullName email')
      .lean();

    return this.enrichTicketsWithSerialMeta(populated);
  }

  /**
   * Bước 3b: Thu ngân chuyển thiết bị từ Quầy sang Bộ phận Kỹ thuật / TTBH kiểm tra (RECEIVED -> DIAGNOSING)
   */
  static async startDiagnosis(ticketId, payload, currentUser) {
    const ticket = await WarrantyTicket.findById(ticketId);
    if (!ticket) {
      throw new AppError('Không tìm thấy phiếu bảo hành.', 404, 'WARRANTY_TICKET_NOT_FOUND');
    }

    this.assertBranchScope(ticket, currentUser);

    if (ticket.status !== WARRANTY_STATUS.RECEIVED) {
      throw new AppError(
        `Chỉ có thể chuyển kỹ thuật kiểm tra khi phiếu ở trạng thái RECEIVED (Hiện tại: ${ticket.status}).`,
        400,
        'INVALID_WARRANTY_TRANSITION'
      );
    }

    ticket.status = WARRANTY_STATUS.DIAGNOSING;
    ticket.diagnosis = {
      ...(ticket.diagnosis?.toObject ? ticket.diagnosis.toObject() : ticket.diagnosis || {}),
      serviceCenterName: payload.serviceCenterName.trim(),
      sentToTechAt: new Date(),
      sentBy: currentUser?._id || currentUser?.id
    };
    if (payload.notes && payload.notes.trim()) {
      ticket.notes = ticket.notes
        ? `${ticket.notes} | Chuyển KT: ${payload.notes.trim()}`
        : `Chuyển KT: ${payload.notes.trim()}`;
    }

    await ticket.save();

    const populated = await WarrantyTicket.findById(ticket._id)
      .populate('productId', 'name slug images brand')
      .populate('branchId', 'name branchCode')
      .populate('staffId', 'fullName email')
      .populate('diagnosis.sentBy', 'fullName email')
      .lean();

    return this.enrichTicketsWithSerialMeta(populated);
  }

  /**
   * Bước 4: Cập nhật kết quả kiểm tra kỹ thuật / TTBH & báo giá
   */
  static async diagnoseTicket(ticketId, payload, currentUser) {
    const ticket = await WarrantyTicket.findById(ticketId);
    if (!ticket) {
      throw new AppError('Không tìm thấy phiếu bảo hành.', 404, 'WARRANTY_TICKET_NOT_FOUND');
    }

    this.assertBranchScope(ticket, currentUser);

    if (
      ![
        WARRANTY_STATUS.RECEIVED,
        WARRANTY_STATUS.DIAGNOSING,
        WARRANTY_STATUS.QUOTATION_PENDING
      ].includes(ticket.status)
    ) {
      throw new AppError(
        `Không thể cập nhật kết quả kỹ thuật khi phiếu đang ở trạng thái ${ticket.status}.`,
        400,
        'INVALID_WARRANTY_TRANSITION'
      );
    }

    const {
      serviceCenterName = '',
      technicianNotes,
      isUnderWarranty,
      partsDescription = '',
      partsCost = 0,
      laborCost = 0
    } = payload;

    // Chống gian lận: không cho STAFF tự duyệt miễn phí 0₫ cho thiết bị đã hết hạn bảo hành
    const serialDoc = await Serial.findOne({ serialNumber: ticket.serialNumber })
      .select('warrantyEndDate')
      .lean();
    const isExpired = Boolean(serialDoc?.warrantyEndDate && new Date(serialDoc.warrantyEndDate) < new Date());
    if (isExpired && Boolean(isUnderWarranty) && currentUser?.role === USER_ROLES.STAFF) {
      throw new AppError(
        'Thiết bị đã hết hạn bảo hành chính hãng. Thu ngân không thể tự duyệt miễn phí 0₫ — cần Quản lý Chi nhánh xác nhận ngoại lệ.',
        403,
        'WARRANTY_EXPIRED_OVERRIDE_FORBIDDEN'
      );
    }

    const totalCost = isUnderWarranty ? 0 : Number(partsCost || 0) + Number(laborCost || 0);

    ticket.diagnosis = {
      serviceCenterName: (serviceCenterName || ticket.diagnosis?.serviceCenterName || '').trim(),
      technicianNotes,
      sentToTechAt: ticket.diagnosis?.sentToTechAt || null,
      sentBy: ticket.diagnosis?.sentBy || null,
      diagnosedAt: new Date(),
      diagnosedBy: currentUser?._id || currentUser?.id
    };

    ticket.quotation = {
      isUnderWarranty: Boolean(isUnderWarranty),
      partsDescription,
      partsCost: isUnderWarranty ? 0 : partsCost,
      laborCost: isUnderWarranty ? 0 : laborCost,
      totalCost
    };

    if (isUnderWarranty) {
      // Bảo hành chính hãng miễn phí -> Tự động duyệt sang REPAIRING
      ticket.customerApproval = {
        status: 'APPROVED',
        approvedVia: 'AUTO_UNDER_WARRANTY',
        note: 'Sản phẩm đủ điều kiện bảo hành chính hãng miễn phí.',
        decidedAt: new Date()
      };
      ticket.status = WARRANTY_STATUS.REPAIRING;
    } else {
      // Có tính phí sửa chữa -> Chờ khách duyệt
      ticket.customerApproval = {
        status: 'PENDING',
        approvedVia: 'NONE',
        note: '',
        decidedAt: null
      };
      ticket.status = WARRANTY_STATUS.QUOTATION_PENDING;
    }

    await ticket.save();

    const populated = await WarrantyTicket.findById(ticket._id)
      .populate('productId', 'name slug images brand')
      .populate('branchId', 'name branchCode')
      .populate('staffId', 'fullName email')
      .populate('diagnosis.diagnosedBy', 'fullName email')
      .lean();

    return this.enrichTicketsWithSerialMeta(populated);
  }

  /**
   * Bước 4 (Duyệt báo giá): Khách hàng hoặc Nhân viên ghi nhận Đồng ý / Từ chối
   */
  static async approveQuotation(idOrCode, payload, currentUser = null) {
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(idOrCode);
    const query = isObjectId ? { _id: idOrCode } : { ticketCode: idOrCode.toUpperCase() };
    const ticket = await WarrantyTicket.findOne(query);
    if (!ticket) {
      throw new AppError('Không tìm thấy phiếu bảo hành.', 404, 'WARRANTY_TICKET_NOT_FOUND');
    }

    if (currentUser) {
      this.assertBranchScope(ticket, currentUser);
    }

    if (![WARRANTY_STATUS.QUOTATION_PENDING, WARRANTY_STATUS.REPAIR_REJECTED].includes(ticket.status)) {
      throw new AppError(
        `Không thể ghi nhận phản hồi báo giá khi phiếu đang ở trạng thái ${ticket.status}.`,
        400,
        'INVALID_WARRANTY_TRANSITION'
      );
    }

    const { approved, approvedVia = 'PHONE', note = '', phone = '' } = payload;

    // Nếu khách tự duyệt trực tuyến (guest / public route), BẮT BUỘC phải có và khớp SĐT trên phiếu
    if (!currentUser) {
      const cleanPhone = (phone || '').trim();
      const ticketPhone = (ticket.customerInfo?.phone || '').trim();
      const phoneVariants = OrderService.buildPhoneVariants(cleanPhone);
      if (!cleanPhone || !ticketPhone || !phoneVariants.includes(ticketPhone)) {
        throw new AppError(
          'Vui lòng cung cấp đúng số điện thoại người gửi bảo hành để xác nhận báo giá.',
          403,
          'PHONE_MISMATCH'
        );
      }
    }

    if (approved) {
      ticket.customerApproval = {
        status: 'APPROVED',
        approvedVia: currentUser ? (approvedVia || 'PHONE') : 'ONLINE',
        note: note || 'Khách hàng đồng ý phương án và chi phí sửa chữa.',
        decidedAt: new Date()
      };
      ticket.status = WARRANTY_STATUS.REPAIRING;
    } else {
      ticket.customerApproval = {
        status: 'REJECTED',
        approvedVia: currentUser ? (approvedVia || 'PHONE') : 'ONLINE',
        note: note || 'Khách hàng từ chối phương án sửa chữa. Hoàn trả nguyên trạng thiết bị.',
        decidedAt: new Date()
      };
      // Khi từ chối, chuyển sang REPAIR_REJECTED và chuẩn bị máy trả khách
      ticket.status = WARRANTY_STATUS.REPAIR_REJECTED;
    }

    await ticket.save();

    const populated = await WarrantyTicket.findById(ticket._id)
      .populate('productId', 'name slug images brand')
      .populate('branchId', 'name branchCode')
      .populate('staffId', 'fullName email')
      .lean();

    return this.enrichTicketsWithSerialMeta(populated);
  }

  /**
   * Bước 5: Xác nhận máy đã sửa xong & về lại quầy -> Chuyển sang READY_FOR_PICKUP
   */
  static async completeRepair(ticketId, payload, currentUser) {
    const ticket = await WarrantyTicket.findById(ticketId);
    if (!ticket) {
      throw new AppError('Không tìm thấy phiếu bảo hành.', 404, 'WARRANTY_TICKET_NOT_FOUND');
    }

    this.assertBranchScope(ticket, currentUser);

    if (ticket.status !== WARRANTY_STATUS.REPAIRING) {
      throw new AppError(
        `Chỉ có thể xác nhận hoàn tất sửa chữa khi phiếu đang ở trạng thái REPAIRING (Hiện tại: ${ticket.status}).`,
        400,
        'INVALID_WARRANTY_TRANSITION'
      );
    }

    const { repairNotes, partsReplaced = [] } = payload;

    ticket.resolution = {
      repairNotes,
      partsReplaced: Array.isArray(partsReplaced) ? partsReplaced : [],
      repairedBy: currentUser?._id || currentUser?.id,
      completedAt: new Date()
    };
    ticket.status = WARRANTY_STATUS.READY_FOR_PICKUP;

    await ticket.save();

    const populated = await WarrantyTicket.findById(ticket._id)
      .populate('productId', 'name slug images brand')
      .populate('branchId', 'name branchCode')
      .populate('staffId', 'fullName email')
      .populate('resolution.repairedBy', 'fullName email')
      .lean();

    return this.enrichTicketsWithSerialMeta(populated);
  }

  /**
   * Khách rút máy về sớm ở giai đoạn RECEIVED / DIAGNOSING (0₫)
   */
  static async cancelTicket(ticketId, payload, currentUser) {
    const ticket = await WarrantyTicket.findById(ticketId);
    if (!ticket) {
      throw new AppError('Không tìm thấy phiếu bảo hành.', 404, 'WARRANTY_TICKET_NOT_FOUND');
    }

    this.assertBranchScope(ticket, currentUser);

    if (![WARRANTY_STATUS.RECEIVED, WARRANTY_STATUS.DIAGNOSING].includes(ticket.status)) {
      throw new AppError(
        `Chỉ có thể hủy/rút máy khi phiếu đang ở trạng thái RECEIVED hoặc DIAGNOSING (Hiện tại: ${ticket.status}).`,
        400,
        'INVALID_WARRANTY_TRANSITION'
      );
    }

    ticket.status = WARRANTY_STATUS.CANCELLED;
    ticket.handover = {
      returnedAt: new Date(),
      staffId: currentUser?._id || currentUser?.id,
      paymentMethod: 'NONE',
      amountPaid: 0,
      shiftId: null,
      voucherCode: '',
      customerNotes: payload.reason
    };

    await ticket.save();

    await Serial.updateOne(
      { serialNumber: ticket.serialNumber },
      { status: SERIAL_STATUS.SOLD }
    );

    await Complaint.updateMany(
      {
        warrantyTicketId: ticket._id,
        status: { $in: [COMPLAINT_STATUS.OPEN, COMPLAINT_STATUS.INVESTIGATING] }
      },
      {
        $set: {
          status: COMPLAINT_STATUS.CLOSED,
          resolutionNote: `Khách rút máy / Hủy bảo hành phiếu ${ticket.ticketCode}: ${payload.reason}`,
          resolvedAt: new Date()
        }
      }
    );

    const populated = await WarrantyTicket.findById(ticket._id)
      .populate('productId', 'name slug images brand')
      .populate('branchId', 'name branchCode')
      .populate('staffId', 'fullName email')
      .populate('handover.staffId', 'fullName email')
      .lean();

    return this.enrichTicketsWithSerialMeta(populated);
  }

  /**
   * Bước 5 & 6: Bàn giao máy cho khách tại quầy -> Thu tiền (nối PosShift nếu CASH) -> Đóng phiếu RETURNED
   */
  static async handoverTicket(ticketId, payload, currentUser) {
    const ticket = await WarrantyTicket.findById(ticketId);
    if (!ticket) {
      throw new AppError('Không tìm thấy phiếu bảo hành.', 404, 'WARRANTY_TICKET_NOT_FOUND');
    }

    this.assertBranchScope(ticket, currentUser);

    if (![WARRANTY_STATUS.READY_FOR_PICKUP, WARRANTY_STATUS.REPAIR_REJECTED].includes(ticket.status)) {
      throw new AppError(
        `Chỉ có thể bàn giao thiết bị khi phiếu ở trạng thái READY_FOR_PICKUP hoặc REPAIR_REJECTED (Hiện tại: ${ticket.status}).`,
        400,
        'INVALID_WARRANTY_TRANSITION'
      );
    }

    const isRejected = ticket.status === WARRANTY_STATUS.REPAIR_REJECTED;
    const finalAmount = isRejected ? 0 : Number(ticket.quotation?.totalCost || 0);
    const finalPaymentMethod = finalAmount > 0 ? (payload.paymentMethod || 'NONE') : 'NONE';

    if (finalAmount > 0 && finalPaymentMethod === 'NONE') {
      throw new AppError(
        'Vui lòng chọn hình thức thanh toán cho chi phí sửa chữa.',
        400,
        'PAYMENT_METHOD_REQUIRED'
      );
    }

    let shiftId = null;
    let voucherCode = '';

    if (finalAmount > 0 && finalPaymentMethod === 'CASH') {
      const activeShift = await PosShiftService.getCurrentShift(currentUser, {
        branchId: ticket.branchId
      });
      if (!activeShift) {
        throw new AppError(
          'Vui lòng mở Ca POS trước khi thu tiền mặt dịch vụ bảo hành để tránh lệch quỹ két tiền.',
          400,
          'POS_SHIFT_REQUIRED'
        );
      }

      if (finalAmount >= 1000) {
        const updatedShift = await PosShiftService.recordCashVoucher(
          activeShift._id,
          {
            type: VOUCHER_TYPES.IN,
            category: 'Thu phí dịch vụ bảo hành',
            amount: finalAmount,
            reason: `Thu phí sửa chữa phiếu ${ticket.ticketCode} (Serial: ${ticket.serialNumber})`
          },
          currentUser
        );
        shiftId = updatedShift._id;
        voucherCode =
          updatedShift.cashVouchers?.[updatedShift.cashVouchers.length - 1]?.voucherCode || '';
      } else {
        shiftId = activeShift._id;
      }
    } else if (finalAmount > 0) {
      const activeShift = await PosShiftService.getCurrentShift(currentUser, {
        branchId: ticket.branchId
      });
      if (activeShift) {
        shiftId = activeShift._id;
      }
    }

    ticket.handover = {
      returnedAt: new Date(),
      staffId: currentUser?._id || currentUser?.id,
      paymentMethod: finalPaymentMethod,
      amountPaid: finalAmount,
      shiftId,
      voucherCode,
      customerNotes: payload.customerNotes || ''
    };
    ticket.status = WARRANTY_STATUS.RETURNED;

    await ticket.save();

    // Khôi phục Serial về trạng thái SOLD
    await Serial.updateOne(
      { serialNumber: ticket.serialNumber },
      { status: SERIAL_STATUS.SOLD }
    );

    // Đóng các yêu cầu bảo hành Online liên kết nếu có
    await Complaint.updateMany(
      {
        warrantyTicketId: ticket._id,
        status: { $in: [COMPLAINT_STATUS.OPEN, COMPLAINT_STATUS.INVESTIGATING] }
      },
      {
        $set: {
          status: COMPLAINT_STATUS.RESOLVED,
          resolutionNote: isRejected
            ? `Đã bàn giao hoàn trả nguyên trạng 0₫ phiếu ${ticket.ticketCode}`
            : `Đã hoàn tất bảo hành & bàn giao thiết bị phiếu ${ticket.ticketCode}`,
          resolvedAt: new Date()
        }
      }
    );

    const populated = await WarrantyTicket.findById(ticket._id)
      .populate('productId', 'name slug images brand')
      .populate('branchId', 'name branchCode')
      .populate('staffId', 'fullName email')
      .populate('handover.staffId', 'fullName email')
      .lean();

    return this.enrichTicketsWithSerialMeta(populated);
  }

  /**
   * Tra cứu công khai phiếu bảo hành bằng ticketCode + phone
   */
  static async trackTicketPublic(ticketCode, phone) {
    const cleanCode = ticketCode.trim().toUpperCase();
    const cleanPhone = phone.trim();

    const ticket = await WarrantyTicket.findOne({ ticketCode: cleanCode })
      .populate('productId', 'name slug images brand skus')
      .populate('branchId', 'name branchCode address phone')
      .populate('staffId', 'fullName email')
      .populate('diagnosis.diagnosedBy', 'fullName')
      .populate('resolution.repairedBy', 'fullName')
      .populate('handover.staffId', 'fullName')
      .lean();

    if (!ticket) {
      throw new AppError('Không tìm thấy phiếu bảo hành với mã được cung cấp.', 404, 'TICKET_NOT_FOUND');
    }

    const ticketPhone = (ticket.customerInfo?.phone || '').trim();
    if (ticketPhone && cleanPhone !== ticketPhone && !ticketPhone.endsWith(cleanPhone)) {
      throw new AppError('Số điện thoại xác thực không khớp với phiếu tiếp nhận.', 403, 'PHONE_MISMATCH');
    }

    return ticket;
  }
}
