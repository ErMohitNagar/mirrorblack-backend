const CONFIG = {
  defaultAttempts: 3,
  defaultDelayMs: 300,
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Retry an async function with exponential backoff.
 * @param {Function} fn - Async function to retry.
 * @param {string} label - Label for log messages.
 * @param {{ attempts?: number, delayMs?: number }} [options]
 * @returns {Promise<*>} Result of the function call.
 */
const withRetry = async (fn, label, options = {}) => {
  const {
    attempts = CONFIG.defaultAttempts,
    delayMs = CONFIG.defaultDelayMs,
  } = options

  let lastError
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn()
    } catch (err) {
      lastError = err
      const isLast = attempt === attempts
      console.warn(
        `[Retry] ${label} attempt ${attempt}/${attempts} failed: ${err.message}${isLast ? ' — giving up.' : ' — retrying...'}`
      )
      if (!isLast) await sleep(delayMs * attempt)
    }
  }

  throw lastError
}

module.exports = { withRetry }
