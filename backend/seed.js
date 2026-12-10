// Run once: npm run seed   -> reloads all roasts from ml/DueDiss_Roast_Collection.csv
require('dotenv').config();
require('./utils/dnsFix');
const mongoose = require('mongoose');
const { seedRoasts } = require('./utils/seedRoasts');

(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const n = await seedRoasts(true);
    console.log(`Seeded ${n} roasts`);
  } catch (err) {
    console.error('Seeding failed:', err.message);
  } finally {
    await mongoose.disconnect();
  }
})();
