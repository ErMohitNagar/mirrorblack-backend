const bcrypt = require('bcryptjs')
const prisma = require('../config/database')

// ==================== CONFIG ====================

const CONFIG = {
  otpLength: 6,
  otpExpiryMinutes: 10,
  maxAttempts: 3,
  resendCooldownSeconds: 60,
  bcryptRounds: 10
}

// ==================== GENERATORS ====================

const generateRawOtp = () => {
  const min = Math.pow(10, CONFIG.otpLength - 1)
  const max = Math.pow(10, CONFIG.otpLength) - 1
  return String(Math.floor(Math.random() * (max - min + 1)) + min)
}

const hashOtp = async (otp) => {
  return bcrypt.hash(otp, CONFIG.bcryptRounds)
}

const compareOtp = async (raw, hashed) => {
  return bcrypt.compare(raw, hashed)
}

const getOtpExpiry = () => {
  const expiry = new Date()
  expiry.setMinutes(expiry.getMinutes() + CONFIG.otpExpiryMinutes)
  return expiry
}

// ==================== COOLDOWN CHECK ====================

const isOnCooldown = (otpLastSentAt) => {
  if (!otpLastSentAt) return false
  const secondsSinceLastSend = (Date.now() - new Date(otpLastSentAt).getTime()) / 1000
  return secondsSinceLastSend < CONFIG.resendCooldownSeconds
}

const getCooldownSecondsRemaining = (otpLastSentAt) => {
  if (!otpLastSentAt) return 0
  const secondsSinceLastSend = (Date.now() - new Date(otpLastSentAt).getTime()) / 1000
  return Math.ceil(CONFIG.resendCooldownSeconds - secondsSinceLastSend)
}

// ==================== CREATE AND STORE OTP ====================

const createOtp = async (userId) => {
  if (!userId || typeof userId !== 'string') {
    throw new Error('createOtp requires a valid userId.')
  }

  const user = await prisma.user.findUnique({ where: { id: userId } })

  if (!user) {
    throw new Error('User not found.')
  }

  // Check cooldown
  if (isOnCooldown(user.otpLastSentAt)) {
    const remaining = getCooldownSecondsRemaining(user.otpLastSentAt)
    const error = new Error(`Please wait ${remaining} seconds before requesting a new code.`)
    error.status = 429
    throw error
  }

  const rawOtp = generateRawOtp()
  const otpHash = await hashOtp(rawOtp)

  await prisma.user.update({
    where: { id: userId },
    data: {
      otpHash,
      otpExpiresAt: getOtpExpiry(),
      otpAttempts: 0,
      otpLastSentAt: new Date()
    }
  })

  return rawOtp
}

// ==================== VERIFY OTP ====================

const verifyOtp = async (userId, rawOtp) => {
  if (!userId || !rawOtp) {
    throw new Error('verifyOtp requires userId and otp.')
  }

  const user = await prisma.user.findUnique({ where: { id: userId } })

  if (!user) {
    throw new Error('User not found.')
  }

  // No OTP on record
  if (!user.otpHash || !user.otpExpiresAt) {
    const error = new Error('No verification code found. Please request a new one.')
    error.status = 400
    throw error
  }

  // OTP expired
  if (new Date() > new Date(user.otpExpiresAt)) {
    await prisma.user.update({
      where: { id: userId },
      data: { otpHash: null, otpExpiresAt: null, otpAttempts: 0 }
    })
    const error = new Error('Verification code has expired. Please request a new one.')
    error.status = 400
    throw error
  }

  // Max attempts exceeded
  if (user.otpAttempts >= CONFIG.maxAttempts) {
    await prisma.user.update({
      where: { id: userId },
      data: { otpHash: null, otpExpiresAt: null, otpAttempts: 0 }
    })
    const error = new Error('Too many incorrect attempts. Please request a new code.')
    error.status = 400
    throw error
  }

  // Compare OTP
  const isValid = await compareOtp(rawOtp, user.otpHash)

  if (!isValid) {
    await prisma.user.update({
      where: { id: userId },
      data: { otpAttempts: { increment: 1 } }
    })
    const attemptsLeft = CONFIG.maxAttempts - (user.otpAttempts + 1)
    const error = new Error(
      attemptsLeft > 0
        ? `Incorrect code. ${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} remaining.`
        : 'Incorrect code. Maximum attempts reached. Please request a new code.'
    )
    error.status = 400
    throw error
  }

  // OTP valid — mark user as verified, clear OTP fields
  await prisma.user.update({
    where: { id: userId },
    data: {
      isVerified: true,
      otpHash: null,
      otpExpiresAt: null,
      otpAttempts: 0,
      otpLastSentAt: null
    }
  })

  return true
}

// ==================== EXPORTS ====================

module.exports = {
  createOtp,
  verifyOtp,
  isOnCooldown,
  getCooldownSecondsRemaining
}
