const mongoose = require('mongoose');

const reminderPolicySchema = new mongoose.Schema(
  {
    policyKey: {
      type: String,
      unique: true,
      default: 'default',
    },
    enabledMilestones: {
      type: [Number], // e.g. [-7, -3, 0, 3] (negative = days before due date, positive = days after due date)
      default: [-7, -3, 0, 3],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('ReminderPolicy', reminderPolicySchema);
