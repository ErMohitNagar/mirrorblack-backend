const prisma = require('../config/database')
const { generateEmbedding, classifyEntry } = require('../services/ai.service')

// ---------------------------------------------------------------------------
// CONFIG — magic numbers and thresholds
// ---------------------------------------------------------------------------

const CONFIG = {
  pagination: {
    defaultPage: 1,
    defaultLimit: 20,
    maxLimit: 50,
  },
  lockThresholdMs: 24 * 60 * 60 * 1000, // 24 hours
}

// ---------------------------------------------------------------------------
// Helpers — pure functions extracted to module level
// ---------------------------------------------------------------------------

const parsePagination = (query) => {
  const page = Math.max(1, parseInt(query.page, 10) || CONFIG.pagination.defaultPage)
  const rawLimit = parseInt(query.limit, 10) || CONFIG.pagination.defaultLimit
  const limit = Math.min(Math.max(1, rawLimit), CONFIG.pagination.maxLimit)
  return { page, limit, skip: (page - 1) * limit }
}

const isEntryExpired = (createdAt) => {
  return Date.now() - new Date(createdAt).getTime() > CONFIG.lockThresholdMs
}

// ---------------------------------------------------------------------------
// Background jobs — fire-and-forget, never block HTTP response
// ---------------------------------------------------------------------------

const runBackgroundEmbedding = (entryId, content) => {
  setImmediate(async () => {
    try {
      const embedding = await generateEmbedding(content)
      await prisma.$executeRaw`
        UPDATE "Entry" SET embedding = ${`[${embedding.join(',')}]`}::vector
        WHERE id = ${entryId}
      `
    } catch (error) {
      console.error('[Background] Embedding failed:', error.message)
    }
  })
}

const runBackgroundClassification = (entryId, content) => {
  setImmediate(async () => {
    try {
      const tags = await classifyEntry(content)
      if (tags.length > 0) {
        await prisma.entryTag.createMany({
          data: tags.map((tag) => ({ entryId, ...tag })),
        })
      }
    } catch (error) {
      console.error('[Background] Classification failed:', error.message)
    }
  })
}

const runBackgroundLock = (entryId) => {
  setImmediate(async () => {
    try {
      await prisma.entry.update({
        where: { id: entryId },
        data: { isLocked: true },
      })
    } catch (error) {
      console.error('[Background] Lock update failed:', error.message)
    }
  })
}

const runBackgroundReEmbed = (entryId, content) => {
  setImmediate(async () => {
    // Delete old tags first, then re-classify
    try {
      await prisma.entryTag.deleteMany({ where: { entryId } })
    } catch (error) {
      console.error('[Background] Tag cleanup failed:', error.message)
    }

    runBackgroundEmbedding(entryId, content)
    runBackgroundClassification(entryId, content)
  })
}

// ---------------------------------------------------------------------------
// Controllers
// ---------------------------------------------------------------------------

/**
 * POST /api/entries — Create a new journal entry.
 * Returns 201 immediately, then fires embedding + classification in background.
 */
const createEntry = async (req, res, next) => {
  try {
    const { content } = req.body
    const userId = req.user.id

    const entry = await prisma.entry.create({
      data: { userId, content },
      select: {
        id: true,
        content: true,
        isLocked: true,
        createdAt: true,
        updatedAt: true,
      },
    })

    res.status(201).json({
      message: 'Entry created successfully.',
      entry,
    })

    // Fire background jobs — non-blocking
    runBackgroundEmbedding(entry.id, content)
    runBackgroundClassification(entry.id, content)
  } catch (err) {
    next(err)
  }
}

/**
 * GET /api/entries — List user entries paginated.
 * Includes tags. Ordered by createdAt DESC.
 */
const getEntries = async (req, res, next) => {
  try {
    const userId = req.user.id
    const { page, limit, skip } = parsePagination(req.query)

    const [entries, total] = await Promise.all([
      prisma.entry.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          content: true,
          isLocked: true,
          createdAt: true,
          updatedAt: true,
          tags: {
            select: {
              id: true,
              category: true,
              label: true,
            },
          },
        },
      }),
      prisma.entry.count({ where: { userId } }),
    ])

    res.status(200).json({
      entries,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    })
  } catch (err) {
    next(err)
  }
}

/**
 * GET /api/entries/:id — Get a single entry with tags and reflection.
 * Auto-locks entries older than 24 hours in the background.
 */
const getEntry = async (req, res, next) => {
  try {
    const userId = req.user.id
    const { id } = req.params

    const entry = await prisma.entry.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        content: true,
        isLocked: true,
        createdAt: true,
        updatedAt: true,
        tags: {
          select: {
            id: true,
            category: true,
            label: true,
          },
        },
        reflections: {
          select: {
            id: true,
            content: true,
            question: true,
            createdAt: true,
          },
          take: 1,
          orderBy: { createdAt: 'desc' },
        },
      },
    })

    if (!entry) {
      return res.status(404).json({ error: 'Entry not found.' })
    }

    if (entry.userId !== userId) {
      return res.status(403).json({ error: 'You do not have permission to access this entry.' })
    }

    // Auto-lock if older than 24 hours — non-blocking
    if (!entry.isLocked && isEntryExpired(entry.createdAt)) {
      runBackgroundLock(entry.id)
      entry.isLocked = true // Reflect in response immediately
    }

    // Remove userId from response
    const { userId: _, ...entryData } = entry

    res.status(200).json({
      entry: entryData,
    })
  } catch (err) {
    next(err)
  }
}

/**
 * PATCH /api/entries/:id — Update entry content.
 * Only allowed if entry is not locked and less than 24 hours old.
 * Re-generates embedding and tags in background.
 */
const updateEntry = async (req, res, next) => {
  try {
    const userId = req.user.id
    const { id } = req.params
    const { content } = req.body

    const entry = await prisma.entry.findUnique({
      where: { id },
      select: { id: true, userId: true, isLocked: true, createdAt: true },
    })

    if (!entry) {
      return res.status(404).json({ error: 'Entry not found.' })
    }

    if (entry.userId !== userId) {
      return res.status(403).json({ error: 'You do not have permission to edit this entry.' })
    }

    if (entry.isLocked) {
      return res.status(403).json({ error: 'Entry is locked and cannot be edited.' })
    }

    if (isEntryExpired(entry.createdAt)) {
      // Lock it now, then reject
      await prisma.entry.update({
        where: { id },
        data: { isLocked: true },
      })
      return res.status(403).json({ error: 'Entry has expired and is now locked.' })
    }

    const updated = await prisma.entry.update({
      where: { id },
      data: { content },
      select: {
        id: true,
        content: true,
        isLocked: true,
        createdAt: true,
        updatedAt: true,
      },
    })

    res.status(200).json({
      message: 'Entry updated successfully.',
      entry: updated,
    })

    // Re-generate embedding and tags in background
    runBackgroundReEmbed(id, content)
  } catch (err) {
    next(err)
  }
}

/**
 * DELETE /api/entries/:id — Hard delete an entry.
 * Cascades to tags and reflections via Prisma schema.
 */
const deleteEntry = async (req, res, next) => {
  try {
    const userId = req.user.id
    const { id } = req.params

    const entry = await prisma.entry.findUnique({
      where: { id },
      select: { id: true, userId: true },
    })

    if (!entry) {
      return res.status(404).json({ error: 'Entry not found.' })
    }

    if (entry.userId !== userId) {
      return res.status(403).json({ error: 'You do not have permission to delete this entry.' })
    }

    await prisma.entry.delete({ where: { id } })

    res.status(204).send()
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------------------------
// Exports — public API only
// ---------------------------------------------------------------------------

module.exports = { createEntry, getEntries, getEntry, updateEntry, deleteEntry }
