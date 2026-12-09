const mongoose = require('mongoose');
const dotenv = require('dotenv');
const User = require('./models/User');

dotenv.config();

async function seed() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB');

    const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
    const adminPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
    if (!adminEmail || !adminPassword) {
      throw new Error('Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD before seeding.');
    }

    // Remove all users
    await User.deleteMany({});
    console.log('🗑️  Cleared existing users');

    // Create administrator from environment configuration - never hardcode credentials.
    const admin = await User.create({
      name: process.env.BOOTSTRAP_ADMIN_NAME || 'System Administrator',
      email: adminEmail,
      password: adminPassword,
      role: 'admin',
      status: 'APPROVED'
    });
    console.log(`👤 Administrator created: ${admin.email}`);

    console.log('\n🎉 Seed completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Seed failed:', error);
    process.exit(1);
  }
}

seed();
