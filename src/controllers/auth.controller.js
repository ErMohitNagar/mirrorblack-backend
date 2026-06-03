const bcrypt = require("bcryptjs");
const prisma = require("../config/database");
const { signToken } = require("../utils/jwt");
const { createOtp, verifyOtp } = require('../services/otp.service');
const { sendOtpEmail } = require('../services/email.service');


const register = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        const existingUser = await prisma.user.findUnique({
            where: {email}
        })

        if (existingUser) {
            return res.status(409).json({
                error: 'An account with this email already exists.'
            })
        }

        const passwordHash = await bcrypt.hash(password, 12)

        const user = await prisma.user.create({
            data: {
                email,
                passwordHash
            },
            select: {
                id: true,
                email: true,
                createdAt: true,
            }
        })

        const rawOtp = await createOtp(user.id)
        await sendOtpEmail(user.email, rawOtp)

        res.status(201).json({
            message: 'Account created. A verification code has been sent to your email.',
            userId: user.id
        })

    } catch (err) {
        next(err)
    }
}

const login = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        const user = await prisma.user.findUnique({
            where: {email},
            select: {
                id: true,
                email: true,
                passwordHash: true,
                isVerified: true,
                createdAt: true,
            }
        })

        const dummyHash = '$2a$12$dummyhashforpreventingtimingattacksXXXXXXXXXXXXXXXXXXXX'
        const passwordToCheck = user ? user.passwordHash : dummyHash
        const isPasswordValid = await bcrypt.compare(password, passwordToCheck)

        if (!user || !isPasswordValid) {
            return res.status(401).json({
                error: 'Invalid credentials.'
            })
        }

        if (!user.isVerified) {
          try {
            const rawOtp = await createOtp(user.id)
            await sendOtpEmail(user.email, rawOtp)
          } catch (err) {
            console.log('[Auth] OTP resend skipped:', err.message)
          }

          return res.status(403).json({
            error: 'Email not verified. A new verification code has been sent.',
            userId: user.id
          })
        }

        const token = signToken(user.id)

        res.status(200).json({
            message: 'Login successful.',
            token,
            user : {
                id: user.id,
                email: user.email,
                createdAt: user.createdAt
            }
        })

    } catch (err) {
        next(err)
    }
}


const getMe = async (req, res, next) => {
    try {
        res.status(200).json({
            user: req.user,
        })
    } catch (err) {
        next(err)
    }
}

const sendOtp = async (req, res, next) => {
  try {
    const { email } = req.body

    if (!email || typeof email !== 'string') {
      return res.status(400).json({ error: 'Email is required.' })
    }

    const user = await prisma.user.findUnique({ where: { email } })

    if (!user) {
      return res.status(200).json({
        message: 'If this email is registered, a verification code has been sent.'
      })
    }

    if (user.isVerified) {
      return res.status(400).json({ error: 'This account is already verified.' })
    }

    const rawOtp = await createOtp(user.id)
    await sendOtpEmail(user.email, rawOtp)

    res.status(200).json({
      message: 'Verification code sent.',
      userId: user.id
    })

  } catch (error) {
    if (error.status === 429) {
      return res.status(429).json({ error: error.message })
    }
    next(error)
  }
}

const verifyEmail = async (req, res, next) => {
  try {
    const { userId, otp } = req.body

    if (!userId || !otp) {
      return res.status(400).json({ error: 'userId and otp are required.' })
    }

    await verifyOtp(userId, otp)

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, createdAt: true }
    })

    const token = signToken(user.id)

    res.status(200).json({
      message: 'Email verified successfully.',
      token,
      user
    })

  } catch (error) {
    if (error.status === 400) {
      return res.status(400).json({ error: error.message })
    }
    next(error)
  }
}

const resendOtp = async (req, res, next) => {
  try {
    const { userId } = req.body

    if (!userId || typeof userId !== 'string') {
      return res.status(400).json({ error: 'userId is required.' })
    }

    const user = await prisma.user.findUnique({ where: { id: userId } })

    if (!user) {
      return res.status(404).json({ error: 'User not found.' })
    }

    if (user.isVerified) {
      return res.status(400).json({ error: 'This account is already verified.' })
    }

    const rawOtp = await createOtp(user.id)
    await sendOtpEmail(user.email, rawOtp)

    res.status(200).json({ message: 'Verification code resent.' })

  } catch (error) {
    if (error.status === 429) {
      return res.status(429).json({ error: error.message })
    }
    next(error)
  }
}

module.exports = {
  register,
  login,
  getMe,
  sendOtp,
  verifyEmail,
  resendOtp
}