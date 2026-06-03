const prisma = require('../config/database')
const { generateReflection } = require('../services/reflection.service')

// ---------------------------------------------------------------------------
// Controllers
// ---------------------------------------------------------------------------

/**
 * POST /api/reflect/:entryId — Generate and save a reflection for an entry.
 * Calls the MIRRORBLACK AI engine. Blocks until the reflection is generated.
 */
const createReflection = async (req, res, next) => {
  try {
    const { entryId } = req.params
    const userId = req.user.id

    // 1. Find entry
    const entry = await prisma.entry.findUnique({
      where: { id: entryId },
      select: { id: true, userId: true, content: true, createdAt: true },
    })

    if (!entry) {
      return res.status(404).json({ error: 'Entry not found.' })
    }

    // 2. Check ownership
    if (entry.userId !== userId) {
      return res.status(403).json({ error: 'You do not have permission to access this entry.' })
    }

    // 3. Check for existing reflection
    const existing = await prisma.reflection.findFirst({
      where: { entryId, userId },
    })

    if (existing) {
      return res.status(409).json({ error: 'A reflection already exists for this entry.' })
    }

    // 4. Fetch entry with embedding via raw query (Unsupported type)
    const entryRows = await prisma.$queryRaw`
      SELECT id, content, "createdAt", embedding::text
      FROM "Entry"
      WHERE id = ${entryId}
    `

    const entryWithEmbedding = entryRows?.[0]
    if (!entryWithEmbedding) {
      return res.status(404).json({ error: 'Entry not found.' })
    }

    // Parse embedding string from pgvector into array
    let parsedEmbedding = null
    if (entryWithEmbedding.embedding) {
      try {
        parsedEmbedding = JSON.parse(entryWithEmbedding.embedding)
      } catch {
        parsedEmbedding = null
      }
    }

    const entryForReflection = {
      id: entryWithEmbedding.id,
      content: entryWithEmbedding.content,
      createdAt: entryWithEmbedding.createdAt,
      embedding: parsedEmbedding,
    }

    // 5. Generate reflection via MIRRORBLACK AI
    const { content, question } = await generateReflection(userId, entryForReflection)

    // 6. Save to database
    const reflection = await prisma.reflection.create({
      data: {
        userId,
        entryId,
        content,
        question,
      },
      select: {
        id: true,
        entryId: true,
        content: true,
        question: true,
        createdAt: true,
      },
    })

    // 7. Return reflection
    res.status(201).json({
      message: 'Reflection generated successfully.',
      reflection,
    })
  } catch (err) {
    next(err)
  }
}

/**
 * GET /api/reflect/:entryId — Get existing reflection for an entry.
 */
const getReflection = async (req, res, next) => {
  try {
    const { entryId } = req.params
    const userId = req.user.id

    const reflection = await prisma.reflection.findFirst({
      where: { entryId, userId },
      select: {
        id: true,
        entryId: true,
        content: true,
        question: true,
        createdAt: true,
      },
    })

    if (!reflection) {
      return res.status(404).json({ error: 'Reflection not found for this entry.' })
    }

    res.status(200).json({
      reflection,
    })
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------------------------
// Exports — public API only
// ---------------------------------------------------------------------------

module.exports = { createReflection, getReflection }
