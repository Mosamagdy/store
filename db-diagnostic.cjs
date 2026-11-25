require('dotenv').config();

const { PrismaClient } = require('@prisma/client');

async function testConnection(name, url) {
  console.log(`\n--- Testing ${name} ---`);

  if (!url) {
    console.log('URL is missing');
    return;
  }

  try {
    const parsed = new URL(url);

    console.log('Host:', parsed.hostname);
    console.log('Port:', parsed.port);
    console.log('Username:', decodeURIComponent(parsed.username));
    console.log('Password present:', Boolean(parsed.password));
    console.log('Password length:', decodeURIComponent(parsed.password).length);

    const prisma = new PrismaClient({
      datasources: { db: { url } },
    });

    try {
      await prisma.$connect();
      console.log('RESULT: CONNECTION SUCCESS');
    } catch (error) {
      console.log('RESULT: CONNECTION FAILED');
      console.log('Error code:', error.errorCode || 'Unknown');
      console.log('Message:', error.message.split('\n')[0]);
    } finally {
      await prisma.$disconnect();
    }
  } catch (error) {
    console.log('URL parsing failed:', error.message);
  }
}

(async () => {
  await testConnection('DATABASE_URL', process.env.DATABASE_URL);
  await testConnection('DIRECT_URL', process.env.DIRECT_URL);
})();