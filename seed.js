const mongoose = require('mongoose');
const dotenv = require('dotenv');
const User = require('./models/User');

dotenv.config();

async function seed() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ Connected to MongoDB');

    // Remove all users
    await User.deleteMany({});
    console.log('🗑️  Cleared existing users');

    // Create main admin user
    const admin = await User.create({
      name: 'Manasai Admin',
      email: 'Manasai@msu.com',
      password: 'ManasaiUniversity@12589',
      role: 'admin',
      status: 'APPROVED'
    });
    console.log('👤 Main Admin created: Manasai@msu.com');

    console.log('\n🎉 Seed completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Seed failed:', error);
    process.exit(1);
  }
}

seed();
