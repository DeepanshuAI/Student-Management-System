/**
 * Local Development Server (starts API with configured DB or zero-setup In-Memory MongoDB
 * seeded with the full 100-student Classes 1st–10th School Demo Dataset & 100 Unpaid Invoices).
 */
require('dotenv').config();
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

if (!process.env.DEMO_MODE) {
  process.env.DEMO_MODE = 'true';
}

const app = require('./server');
const User = require('./models/User');
const Student = require('./models/Student');
const SchoolClass = require('./models/SchoolClass');
const FeeStructure = require('./models/FeeStructure');
const Invoice = require('./models/Invoice');
const Payment = require('./models/Payment');
const Attendance = require('./models/Attendance');
const { getEffectiveMongoUri } = require('./utils/schoolConfig');
const { seedDemoDataset, ensureDemoDataReady } = require('./scripts/seedDemoData');

const PORT = process.env.PORT || 5000;

async function start() {
  let memoryServer = null;
  const configuredUri = getEffectiveMongoUri(process.env);

  if (configuredUri) {
    await mongoose.connect(configuredUri);
    await ensureDemoDataReady({ quiet: false });
    console.log(`Connected to configured MongoDB (${mongoose.connection.host})`);
  } else {
    memoryServer = await MongoMemoryServer.create();
    await mongoose.connect(memoryServer.getUri());
    await Promise.all([
      User.syncIndexes(),
      Student.syncIndexes(),
      SchoolClass.syncIndexes(),
      FeeStructure.syncIndexes(),
      Invoice.syncIndexes(),
      Payment.syncIndexes(),
      Attendance.syncIndexes(),
    ]);
    await seedDemoDataset({ quiet: false });
    console.log('Local in-memory MongoDB started with 100 demo students & 100 unpaid invoices.');
  }

  const server = app.listen(PORT, () => {
    console.log(`API running at http://localhost:${PORT}/api (DEMO_MODE=${process.env.DEMO_MODE})`);
  });

  const shutdown = async () => {
    server.close();
    await mongoose.disconnect();
    if (memoryServer) await memoryServer.stop();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start local server:', err);
  process.exit(1);
});
