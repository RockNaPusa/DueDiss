const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    task: { type: mongoose.Schema.Types.ObjectId, ref: 'Task' },
    action: {
      type: String,
      required: true,
      enum: [
        'TASK_CREATED',
        'TASK_UPDATED',
        'TASK_DELETED',
        'BECAME_OVERDUE',
        'COMPLETED_ON_TIME',
        'COMPLETED_LATE',
        'MERCY_RULE_APPLIED',
        'ROASTER_MUTED',
        'ROASTER_UNMUTED',
        'XP_FARMING_FLAGGED',
        'FRIEND_ADDED',
        'AI_SCHEDULE_PLANNED',
        // Dec 17: Google sign-in, friend requests, settings
        'LOGIN_GOOGLE',
        'SIGNUP_GOOGLE',
        'FRIEND_REQUEST_SENT',
        'FRIEND_ACCEPTED',
        'FRIEND_REQUEST_DECLINED',
        'SETTINGS_UPDATED',
        'PASSWORD_CHANGED',
      ],
    },
    details: { type: String, default: '' },
  },
  { timestamps: true }
);

const AuditLog = mongoose.model('AuditLog', auditLogSchema);

// Writing to the log must NEVER make the real action fail (sign-up, friend request, ...).
// If the log entry can't be saved, we print a warning and carry on.
const originalCreate = AuditLog.create.bind(AuditLog);
AuditLog.create = async (...args) => {
  try {
    return await originalCreate(...args);
  } catch (err) {
    console.warn('Audit log entry skipped:', err.message);
    return null;
  }
};

module.exports = AuditLog;
