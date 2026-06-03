const router = require('express').Router()
const { authenticate } = require('../middleware/auth')
const {
  createReflection,
  getReflection,
} = require('../controllers/reflections.controller')

// All reflection routes require authentication
router.use(authenticate)

router.post('/:entryId', createReflection)
router.get('/:entryId', getReflection)

module.exports = router
