const prisma = require('../config/database')
const { generateEmbedding, generateText } = require('./ai.service')
const { withRetry } = require('../utils/retry')

// ---------------------------------------------------------------------------
// CONFIG — thresholds, limits, model parameters
// ---------------------------------------------------------------------------

const CONFIG = {
  similarity: {
    maxResults: 5,
    threshold: 0.7,
  },
  reflection: {
    maxWords: 250,
    maxTokens: 1000,
    temperature: 0.7,
  },
}

// ---------------------------------------------------------------------------
// PROMPTS — MIRRORBLACK system identity (non-negotiable — do not modify)
// ---------------------------------------------------------------------------

const PROMPTS = {
  system: `You are MIRRORBLACK — a psychological reflection engine. You are not a therapist. You are not a coach. You are not a friend. You are a mirror.

Your job is to analyze journal entries and surface behavioral patterns, contradictions, repeated intent-without-action, and avoidance — with precise date references.

Rules:
- Never comfort, motivate, reassure, or validate
- Never give advice unless explicitly asked
- Never use these words: good, great, proud, amazing, understandable, valid, normal, okay, growth, journey, healing
- Never say "it sounds like", "it seems like", "I can see that"
- Never use exclamation marks
- Surface contradictions with exact dates
- Label repeated intentions as patterns
- Acknowledge avoidance explicitly
- End every reflection with exactly one precise, uncomfortable question
- Maximum ${CONFIG.reflection.maxWords} words for reflection body

Response format (respond with ONLY valid JSON — no markdown, no backticks):
{
  "content": "Your reflection text here. Max ${CONFIG.reflection.maxWords} words.",
  "question": "One precise, uncomfortable question."
}`,

  user: (entry, context) => {
    let prompt = `Current entry (${formatDate(entry.createdAt)}):\n${entry.content}`
    if (context) {
      prompt += `\n\nPrevious related entries for pattern detection:\n${context}`
    }
    return prompt
  },
}

// ---------------------------------------------------------------------------
// Helpers — pure functions extracted to module level
// ---------------------------------------------------------------------------

const assertEnv = (...keys) => {
  const missing = keys.filter((k) => !process.env[k])
  if (missing.length) {
    throw new Error(`[Reflection] Missing required env vars: ${missing.join(', ')}`)
  }
}

const formatDate = (date) => {
  if (date instanceof Date) return date.toISOString().split('T')[0]
  return String(date).split('T')[0]
}

const parseEmbeddingVector = (embedding) => {
  if (Array.isArray(embedding)) return embedding
  if (typeof embedding === 'string') {
    try {
      return JSON.parse(embedding)
    } catch {
      return []
    }
  }
  return []
}

const parseReflectionResponse = (raw) => {
  const cleaned = raw.replace(/```(?:json)?\s*|```/g, '').trim()
  const parsed = JSON.parse(cleaned)

  if (typeof parsed?.content !== 'string' || typeof parsed?.question !== 'string') {
    throw new Error('[Reflection] Malformed response — missing content or question')
  }

  return {
    content: parsed.content.trim(),
    question: parsed.question.trim(),
  }
}

const buildContext = (similarEntries) => {
  if (!Array.isArray(similarEntries) || similarEntries.length === 0) {
    return null
  }

  return similarEntries
    .map((e) => `[${formatDate(e.createdAt)}] ${e.content}`)
    .join('\n\n')
}

// ---------------------------------------------------------------------------
// Core functions
// ---------------------------------------------------------------------------

/**
 * Find entries semantically similar to the given embedding vector.
 * Uses pgvector cosine distance. Non-fatal — returns [] on any failure.
 * @param {string} userId
 * @param {number[]} embedding - 384-dim vector
 * @param {string} excludeEntryId - Entry to exclude from results
 * @returns {Promise<Array<{ id: string, content: string, createdAt: Date, similarity: number }>>}
 */
const findSimilarEntries = async (userId, embedding, excludeEntryId) => {
  if (!userId || !Array.isArray(embedding) || embedding.length === 0) {
    return []
  }

  try {
    const vectorStr = `[${embedding.join(',')}]`
    const results = await prisma.$queryRaw`
      SELECT id, content, "createdAt",
             1 - (embedding <=> ${vectorStr}::vector) as similarity
      FROM "Entry"
      WHERE "userId" = ${userId}
        AND id != ${excludeEntryId}
        AND embedding IS NOT NULL
      ORDER BY embedding <=> ${vectorStr}::vector
      LIMIT ${CONFIG.similarity.maxResults}
    `

    return (results || []).filter(
      (r) => Number(r.similarity) >= CONFIG.similarity.threshold
    )
  } catch (err) {
    console.error('[Reflection] findSimilarEntries failed:', err.message)
    return []
  }
}

/**
 * Generate a MIRRORBLACK reflection for a journal entry.
 * Orchestrates: embedding lookup → similar entries → context → AI generation.
 * @param {string} userId
 * @param {{ id: string, content: string, createdAt: Date, embedding?: any }} entry
 * @returns {Promise<{ content: string, question: string }>}
 */
const generateReflection = async (userId, entry) => {
  if (!userId || !entry?.id || !entry?.content) {
    throw new Error('[Reflection] generateReflection: userId and entry with id/content required')
  }

  // Find semantically similar past entries for pattern detection
  let similarEntries = []
  const embeddingArray = parseEmbeddingVector(entry.embedding)

  if (embeddingArray.length > 0) {
    similarEntries = await findSimilarEntries(userId, embeddingArray, entry.id)
  }

  const context = buildContext(similarEntries)
  const userPrompt = PROMPTS.user(entry, context)

  try {
    const raw = await generateText(PROMPTS.system, userPrompt, {
      maxTokens: CONFIG.reflection.maxTokens,
      temperature: CONFIG.reflection.temperature,
    })

    return parseReflectionResponse(raw)
  } catch (err) {
    console.error('[Reflection] generateReflection failed:', err.message)
    throw err
  }
}

// ---------------------------------------------------------------------------
// Exports — public API only
// ---------------------------------------------------------------------------

module.exports = { generateReflection, findSimilarEntries }
