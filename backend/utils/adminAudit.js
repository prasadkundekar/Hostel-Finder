import AdminAuditLog from '../models/AdminAuditLog.js';

export const recordAdminAudit = async ({
  adminId,
  action,
  targetType,
  targetId,
  summary,
  metadata = {},
}) => {
  if (!adminId || !targetId) return null;
  return AdminAuditLog.create({
    admin: adminId,
    action,
    targetType,
    targetId,
    summary: String(summary || action).slice(0, 300),
    metadata,
  });
};

