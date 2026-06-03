/**
 * MIRRORBLACK — Email Verification Tests
 * Part 7 of the Email Verification Specification
 * 
 * Run: node test/email-verification.test.js
 */

const { PrismaClient } = require('@prisma/client')
const bcrypt = require('bcryptjs')
const prisma = new PrismaClient()

const BASE_URL = 'http://localhost:5000'

// State across tests
let testUserId = ''
const KNOWN_OTP = '123456'
let knownOtpHash = ''

const passed = []
const failed = []

async function request(method, path, body = null) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
  }
  if (body) opts.body = JSON.stringify(body)

  const res = await fetch(`${BASE_URL}${path}`, opts)
  let data = null
  const text = await res.text()
  try { data = JSON.parse(text) } catch { data = text }
  return { status: res.status, data }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg)
}

async function runTest(name, fn) {
  try {
    await fn()
    console.log(`  ✅ ${name}`)
    passed.push(name)
  } catch (err) {
    console.log(`  ❌ ${name}: ${err.message}`)
    failed.push({ name, error: err.message })
  }
}

async function setup() {
  knownOtpHash = await bcrypt.hash(KNOWN_OTP, 10)
  // Clean up any previous test user
  await prisma.user.deleteMany({
    where: { email: { in: ['new@test.com', 'unverified@test.com'] } }
  })
}

async function main() {
  console.log('\n========================================')
  console.log('MIRRORBLACK — Email Verification Tests')
  console.log('========================================\n')

  await setup()

  // --- Test 1: Register triggers OTP email ---
  await runTest('Test 1 — Register triggers OTP email', async () => {
    const { status, data } = await request('POST', '/api/auth/register', {
      email: 'new@test.com',
      password: 'Test@1234'
    })
    assert(status === 201, `Expected 201, got ${status}`)
    assert(data.userId, 'Missing userId in response')
    testUserId = data.userId
    
    // Verify user created with isVerified: false
    const user = await prisma.user.findUnique({ where: { id: testUserId } })
    assert(!user.isVerified, 'Expected isVerified to be false')
    assert(user.otpHash, 'Expected otpHash to be set')
  })

  // Set known OTP hash for subsequent tests
  await prisma.user.update({
    where: { id: testUserId },
    data: {
      otpHash: knownOtpHash,
      otpExpiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 mins future
      otpAttempts: 0
    }
  })

  // --- Test 3: Verify with wrong OTP ---
  await runTest('Test 3 — Verify with wrong OTP', async () => {
    const { status, data } = await request('POST', '/api/auth/verify-otp', {
      userId: testUserId,
      otp: '000000'
    })
    assert(status === 400, `Expected 400, got ${status}`)
    assert(data.error.includes('remaining'), `Expected attempts remaining message, got: ${data.error}`)
  })

  // --- Test 5: Max attempts lockout ---
  await runTest('Test 5 — Max attempts lockout', async () => {
    // 1st attempt already done in Test 3, do 2 more to hit max, then 1 more to trigger clear
    await request('POST', '/api/auth/verify-otp', { userId: testUserId, otp: '000000' }) // 2nd
    await request('POST', '/api/auth/verify-otp', { userId: testUserId, otp: '000000' }) // 3rd
    const { status, data } = await request('POST', '/api/auth/verify-otp', { userId: testUserId, otp: '000000' }) // 4th
    assert(status === 400, `Expected 400, got ${status}`)
    assert(data.error.includes('Maximum attempts reached'), `Expected lockout message, got: ${data.error}`)

    // Check DB fields cleared
    const user = await prisma.user.findUnique({ where: { id: testUserId } })
    assert(user.otpHash === null, 'Expected otpHash to be null')
    assert(user.otpAttempts === 0, 'Expected otpAttempts to be 0')
  })

  // Restore known OTP hash
  await prisma.user.update({
    where: { id: testUserId },
    data: {
      otpHash: knownOtpHash,
      otpExpiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 mins future
      otpAttempts: 0
    }
  })

  // --- Test 2: Verify with correct OTP ---
  await runTest('Test 2 — Verify with correct OTP', async () => {
    const { status, data } = await request('POST', '/api/auth/verify-otp', {
      userId: testUserId,
      otp: KNOWN_OTP
    })
    assert(status === 200, `Expected 200, got ${status}`)
    assert(data.token, 'Missing token in response')
    assert(data.user, 'Missing user in response')

    const user = await prisma.user.findUnique({ where: { id: testUserId } })
    assert(user.isVerified, 'Expected isVerified to be true')
  })

  // --- Test 4: Verify with expired OTP ---
  await runTest('Test 4 — Verify with expired OTP', async () => {
    // Create new unverified user
    const user = await prisma.user.create({
      data: {
        email: 'expired@test.com',
        passwordHash: 'dummy',
        otpHash: knownOtpHash,
        otpExpiresAt: new Date(Date.now() - 1000), // Past
      }
    })

    const { status, data } = await request('POST', '/api/auth/verify-otp', {
      userId: user.id,
      otp: KNOWN_OTP
    })
    assert(status === 400, `Expected 400, got ${status}`)
    assert(data.error.includes('expired'), `Expected expired message, got: ${data.error}`)
    
    await prisma.user.delete({ where: { id: user.id } })
  })

  // --- Test 6: Resend cooldown ---
  await runTest('Test 6 — Resend cooldown', async () => {
    // Register unverified user to get a fresh cooldown state
    const regRes = await request('POST', '/api/auth/register', {
      email: 'unverified@test.com',
      password: 'Test@1234'
    })
    const uid = regRes.data.userId

    // Immediately call resend-otp
    const { status, data } = await request('POST', '/api/auth/resend-otp', {
      userId: uid
    })
    assert(status === 429, `Expected 429, got ${status}`)
    assert(data.error.includes('wait'), `Expected wait message, got: ${data.error}`)
  })

  // --- Test 7: Login with unverified account ---
  await runTest('Test 7 — Login with unverified account', async () => {
    const { status, data } = await request('POST', '/api/auth/login', {
      email: 'unverified@test.com',
      password: 'Test@1234'
    })
    assert(status === 403, `Expected 403, got ${status}`)
    assert(data.userId, 'Missing userId in response')
    assert(data.error.includes('not verified'), `Expected unverified message, got: ${data.error}`)
  })

  // --- Test 8: Login with verified account ---
  await runTest('Test 8 — Login with verified account', async () => {
    const { status, data } = await request('POST', '/api/auth/login', {
      email: 'new@test.com', // testUserId is verified from Test 2
      password: 'Test@1234'
    })
    assert(status === 200, `Expected 200, got ${status}`)
    assert(data.token, 'Missing token in response')
  })

  // --- Test 9: Seed user login (pre-verified) ---
  await runTest('Test 9 — Seed user login (pre-verified)', async () => {
    // Make sure seed user exists and is verified
    await prisma.user.upsert({
      where: { email: 'demo@mirrorblack.com' },
      update: { isVerified: true },
      create: {
        email: 'demo@mirrorblack.com',
        passwordHash: await bcrypt.hash('Mirror@2024', 10),
        isVerified: true
      }
    })

    const { status, data } = await request('POST', '/api/auth/login', {
      email: 'demo@mirrorblack.com',
      password: 'Mirror@2024'
    })
    assert(status === 200, `Expected 200, got ${status}`)
    assert(data.token, 'Missing token in response')
  })

  // ========================================================================
  // SUMMARY
  // ========================================================================
  console.log('\n========================================')
  console.log(`RESULTS: ${passed.length} passed, ${failed.length} failed`)
  console.log('========================================')
  
  if (failed.length > 0) {
    console.log('\nFailed tests:')
    failed.forEach(f => console.log(`  ❌ ${f.name}: ${f.error}`))
  }
}

main().catch(err => {
  console.error('Fatal error:', err)
  process.exit(1)
})
