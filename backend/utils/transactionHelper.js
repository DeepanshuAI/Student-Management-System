const mongoose = require('mongoose');

/**
 * Executes `work(session)` inside a MongoDB transaction when running on a replica set
 * (e.g. MongoDB Atlas). If the server is a standalone instance without replica-set
 * transaction support, gracefully falls back to `work(null)` where callers rely on
 * atomic conditional `findOneAndUpdate` guards.
 */
async function runWithTransaction(work) {
  let session = null;
  try {
    session = await mongoose.startSession();
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return { result, usedTransaction: true };
  } catch (err) {
    const isUnsupportedTx =
      err?.code === 20 ||
      err?.codeName === 'IllegalOperation' ||
      /Transaction numbers are only allowed on a replica set member or mongos/i.test(err?.message || '') ||
      /Sessions are not supported/i.test(err?.message || '');

    if (isUnsupportedTx) {
      const result = await work(null);
      return { result, usedTransaction: false };
    }
    throw err;
  } finally {
    if (session) {
      await session.endSession();
    }
  }
}

module.exports = { runWithTransaction };
