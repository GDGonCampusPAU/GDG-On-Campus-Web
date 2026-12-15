const mongoose = require('mongoose');

// Tek kayıt: _id 'bevy'
const syncStateSchema = new mongoose.Schema(
  {
    _id: String,
    lastSuccessAt: Date,
    lastAttemptAt: Date,
    lastError: { type: String, default: null }
  },
  { timestamps: false, versionKey: false }
);

module.exports = mongoose.model('SyncState', syncStateSchema);
