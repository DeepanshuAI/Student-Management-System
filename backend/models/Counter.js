const mongoose = require('mongoose');

const counterSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
    },
    seq: {
      type: Number,
      default: 0,
    },
  },
  { versionKey: false }
);

/**
 * Atomically increments and returns the next sequence number for a named counter.
 */
counterSchema.statics.getNextSequence = async function getNextSequence(key, session = null) {
  const options = { upsert: true, new: true };
  if (session) options.session = session;
  const counter = await this.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    options
  );
  return counter.seq;
};

module.exports = mongoose.model('Counter', counterSchema);
