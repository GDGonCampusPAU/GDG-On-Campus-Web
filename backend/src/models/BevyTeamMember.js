const mongoose = require('mongoose');

const bevyTeamMemberSchema = new mongoose.Schema(
  {
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    title: { type: String, trim: true },
    avatarUrl: { type: String, trim: true },
    order: Number
  },
  { timestamps: false, versionKey: false }
);

bevyTeamMemberSchema.index({ firstName: 1, lastName: 1, title: 1 }, { unique: true });

module.exports = mongoose.model('BevyTeamMember', bevyTeamMemberSchema);
