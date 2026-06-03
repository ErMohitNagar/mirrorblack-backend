const router = require('express').Router();
const { register, login, getMe, sendOtp, verifyEmail, resendOtp } = require('../controllers/auth.controller')
const { authenticate } = require('../middleware/auth')
const { registerValidation, loginValidation, verifyOtpValidation, resendOtpValidation, validate } = require('../utils/validation')

router.post('/register', registerValidation, validate, register);

router.post('/login', loginValidation, validate, login);

router.get('/me', authenticate, getMe);

router.post('/send-otp', sendOtp)
router.post('/verify-otp', verifyOtpValidation, validate, verifyEmail)
router.post('/resend-otp', resendOtpValidation, validate, resendOtp)

module.exports = router;
