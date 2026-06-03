const { body, validationResult } = require('express-validator')

const registerValidation = [
    body('email')
        .trim()
        .notEmpty().withMessage('Email is required')
        .isEmail().withMessage('Please provide a valid email address.')
        .normalizeEmail(),

    body('password')
        .notEmpty().withMessage('Password is required')
        .isLength({ min: 8}).withMessage('Password must be at least 8 characters.')
        .matches(/[A-Z]/).withMessage('Password must contain at least one uppercase letter.')
        .matches(/[0-9]/).withMessage('Password must contain at least one number.')
        .matches(/[!@#$%^&*]/).withMessage('Password must contain at least one special character (!@#$%^&*).')
]

const loginValidation = [
    body('email')
        .trim()
        .notEmpty().withMessage('Email is required')
        .isEmail().withMessage('Please provide a valid email address.')
        .normalizeEmail(),

    body('password')
        .notEmpty().withMessage('Password is required')
]

const entryValidation = [
    body('content')
        .trim()
        .notEmpty().withMessage('Entry Content is required')
        .isLength({ min: 10 }).withMessage('Entry must be at least 10 characters.')
        .isLength({ max: 10000 }).withMessage('Entry cannot exceed 10000 characters.')
]

const verifyOtpValidation = [
  body('userId')
    .trim()
    .notEmpty().withMessage('userId is required.'),

  body('otp')
    .trim()
    .notEmpty().withMessage('OTP is required.')
    .isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits.')
    .isNumeric().withMessage('OTP must contain numbers only.')
]

const resendOtpValidation = [
  body('userId')
    .trim()
    .notEmpty().withMessage('userId is required.')
]

const validate = (req, res, next) => {
    const errors = validationResult(req)

    if (!errors.isEmpty()) {
        return res.status(400).json({
            error: 'validation failed',
            details: errors.array().map(err => ({
                field: err.path,
                message: err.msg,
            }))
        })
    }

    next()
}

module.exports = {
    registerValidation,
    loginValidation,
    entryValidation,
    verifyOtpValidation,
    resendOtpValidation,
    validate
}