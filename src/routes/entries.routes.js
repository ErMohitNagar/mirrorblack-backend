const router = require('express').Router()
const { authenticate } = require('../middleware/auth')
const { entryValidation, validate } = require('../utils/validation')
const {
  createEntry,
  getEntries,
  getEntry,
  updateEntry,
  deleteEntry,
} = require('../controllers/entries.controller')

// All entry routes require authentication
router.use(authenticate)

router.post('/', entryValidation, validate, createEntry)
router.get('/', getEntries)
router.get('/:id', getEntry)
router.patch('/:id', entryValidation, validate, updateEntry)
router.delete('/:id', deleteEntry)

module.exports = router
