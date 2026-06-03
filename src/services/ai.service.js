const { VoyageAIClient } = require('voyageai')
const { withRetry } = require('../utils/retry')

const CONFIG = {
    voyage: {
        model: 'voyage-3-lite'
    },
    openrouter: {
        headers: {
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://mirrorblack.app',
            'X-Title': 'MIRRORBLACK'
        }
    },
    classification: {
        maxTags: 5,
        maxTokens: 500,
        temperature: 0.2,
        validCategories: Object.freeze(['INTENT', 'BELIEF', 'FEAR', 'OUTCOME'])
    },
    generation: {
        maxTokens: 1000,
        temperature: 0.7,
    }
}


const PROMPTS = {
    classifySystem: `\
    You are a classification engine. Analyze journal entries and extract structured tags Respond with ONLY a valid JSON array - no explanation, no markdown, no backticks.
    
    Tag format:
    [
        { "category": "INTENT", "label": "wants to start a business" },
        { "category": "FEAR", "label": "fear of failure" }
    ]
    
    Categories:
    INTENT - something the person wants to do or plans to do
    BELIEF - something the person believes about themselves or the world
    FEAR - something the person is afraid of or avoiding
    OUTCOME - a specific action or event that was successfully completed (do not include failures to act)
    
    Rules:
    - Only extract tags clearly present in the text
    - Labels must be lowercase, concise, and specific
    - Return [] if nothing clear is present
    - Maximum ${CONFIG.classification.maxTags} tags`,

    classifyUser: (content) => `Classify this journal entry:\n\n${content}`
}

const assertEnv = (...keys) => {
    const missing = keys.filter((k) => !process.env[k])
    if (missing.length) {
        throw new Error(`[AI] Missing required env vars: ${missing.join(', ')}`)
    }
}




const isValidTag = (tag) =>
    tag !== null &&
    typeof tag === 'object' &&
    typeof tag.category === 'string' &&
    typeof tag.label === 'string' &&
    CONFIG.classification.validCategories.includes(tag.category) &&
    tag.label.trim().length > 0

const parseTagsFromRaw = (raw) => {
    const cleaned = raw.replace(/```(?:json)?\s*|```/g, '').trim()
    const parsed = JSON.parse(cleaned)

    if(!Array.isArray(parsed)) {
        console.warn('[AI] Classification returned non-array - defaulting to []')
        return []
    }

    return parsed
        .filter(isValidTag)
        .slice(0, CONFIG.classification.maxTags)
}

let _voyageClient = null

const getVoyageClient = () => {
    if (!_voyageClient) {
        assertEnv('VOYAGE_API_KEY')
        _voyageClient = new VoyageAIClient({ apiKey: process.env.VOYAGE_API_KEY })
    }
    return _voyageClient
}

/**
 * Generate a vector embedding for the given text.
 * @param {string} text - Non-empty string to embed.
 * @returns {Promise<number[]>} Embedding vector.
 */
const generateEmbedding = async (text) => {
    if (!text || typeof text !== 'string') {
        throw new Error('[AI] generateEmbedding: text must be a non-empty string.')
    }

    return withRetry(async () => {
        const response = await  getVoyageClient().embed({
            input: [text],
            model: CONFIG.voyage.model
        })

        const embedding = response?.data?.[0]?.embedding
        if (!Array.isArray(embedding) || embedding.length === 0) {
            throw new Error('Malformed embedding responses.')
        }
        return embedding
    }, 'generateEmbedding')
}

/**
 * Generate a text completion via OpenRouter.
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {{ maxTokens?: number, temperature?: number }} [options]
 * @returns {Promise<string>}
 */

const generateText = async (systemPrompt, userPrompt, options = {}) => {
    assertEnv('OPENROUTER_BASE_URL', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL')
    const { OPENROUTER_BASE_URL,OPENROUTER_API_KEY, OPENROUTER_MODEL } = process.env

    if (!systemPrompt?.trim() || !userPrompt?.trim()) {
        throw new TypeError('[AI] generateText: system prompt and userPrompt are required.')
    }

    const {
        maxTokens = CONFIG.generation.maxTokens,
        temperature = CONFIG.generation.temperature
    } = options

    return withRetry(async () => {
        const response = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
            method: 'POST',
            headers: {
                ...CONFIG.openrouter.headers,
                Authorization: `Bearer ${OPENROUTER_API_KEY}`
            },
            body: JSON.stringify({
                model: OPENROUTER_MODEL,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt }
                ],
                maxTokens: maxTokens,
                temperature
            })
        })

    if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body?.error?.message || `HTTP ${response.status} ${response.statusText}`)
    }

    const data = await response.json()
        const content = data?.choices?.[0]?.message?.content

        if (typeof content !== 'string') {
            throw new Error('Malformed OpenRouter response - missing content.')
        }

        return content.trim()
    }, 'generateText')
}


/**
 * Classify a journal entry into structured tags.
 * Non-fatal — always resolves (returns [] on any failure).
 * @param {string} content
 * @returns {Promise<Array<{ category: string, label: string }>>}
 */
const classifyEntry = async (content) => {
    if (!content?.trim()) return []

    try {
        const raw = await generateText(
            PROMPTS.classifySystem,
            PROMPTS.classifyUser(content),
            {
                maxTokens: CONFIG.classification.maxTokens,
                temperature: CONFIG.classification.temperature,
            }
        )
        return parseTagsFromRaw(raw)
    } catch (err) {
        console.error('[AI] classifyEntry failed (non-fatal):', err.message)
        return []
    }
}


module.exports = { generateEmbedding, generateText, classifyEntry }