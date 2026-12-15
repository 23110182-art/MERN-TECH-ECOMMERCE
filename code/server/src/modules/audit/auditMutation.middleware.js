import { AUDIT_ACTIONS } from './auditLog.model.js';
import { AuditLogService } from './auditLog.service.js';

const mutationMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const transientRoutes = new Set(['/refresh', '/refresh-token', '/quote', '/preview']);
const transientUrlSuffixes = ['/refresh', '/refresh-token', '/quote', '/preview'];

function extractIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

export function auditMutation(req, res, next) {
  if (!mutationMethods.has(req.method)) return next();

  const sendJson = res.json.bind(res);
  let recorded = false;

  res.json = (body) => {
    if (recorded) return sendJson(body);
    recorded = true;

    const route = typeof req.route?.path === 'string' ? req.route.path : null;
    const cleanUrl = (req.originalUrl || req.url || '').split('?')[0];
    const statusCode = res.statusCode;

    if (
      (route && transientRoutes.has(route)) ||
      transientUrlSuffixes.some((suffix) => cleanUrl.endsWith(suffix)) ||
      (req.method === 'PUT' && cleanUrl.endsWith('/cart'))
    ) {
      return sendJson(body);
    }

    // Nếu không khớp route nào (ví dụ 404 URL lạ) thì bỏ qua, nhưng vẫn ghi lại lỗi phân quyền 401/403 ở tầng router
    if (!route && statusCode !== 401 && statusCode !== 403) {
      return sendJson(body);
    }

    const path = route ? `${req.baseUrl}${route}` : cleanUrl;
    const { id } = req.params || {};
    const actor = req.user
      ? { ...req.user, branchId: req.scopedBranchId || req.user.branchId }
      : { fullName: 'Khách vãng lai' };

    void AuditLogService.record({
      actor,
      action: AUDIT_ACTIONS.API_MUTATION,
      target: {
        model: 'ApiRequest',
        code: `${req.method} ${path}`,
        entityId: /^[a-f\d]{24}$/i.test(id || '') ? id : null
      },
      changes: { after: { statusCode } },
      context: {
        ipAddress: extractIp(req),
        userAgent: typeof req.get === 'function' ? req.get('user-agent') || '' : ''
      },
      status: statusCode < 400 ? 'SUCCESS' : 'FAILURE'
    }).finally(() => sendJson(body));
    return res;
  };
  next();
}
