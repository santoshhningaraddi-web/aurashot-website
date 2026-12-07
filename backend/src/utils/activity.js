import { ActivityLog } from '../models/ActivityLog.js';

export async function logActivity({ actor = null, action, eventId = null, summary, metadata = {} }) {
  try {
    await ActivityLog.create({
      actorId: actor?._id || actor?.id || null,
      actorName: actor?.name || 'System',
      actorRole: actor?.role || 'system',
      action,
      eventId,
      summary,
      metadata,
    });
  } catch (err) {
    console.error('[ActivityLog] Failed to record activity:', err.message);
  }
}
