/**
 * MIRRORBLACK — Backend API Integration Tests
 * Part 1 of the Integration Testing Specification
 * 
 * Run: node test/integration.test.js
 */

const BASE_URL = 'http://localhost:5000'

// State across tests
let token = ''
let token2 = ''
let entryId = ''
let reflectionEntryId = ''

const passed = []
const failed = []

async function request(method, path, body = null, authToken = null) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
  }
  if (authToken) opts.headers['Authorization'] = `Bearer ${authToken}`
  if (body) opts.body = JSON.stringify(body)

  const res = await fetch(`${BASE_URL}${path}`, opts)
  let data = null
  const text = await res.text()
  try { data = JSON.parse(text) } catch { data = text }
  return { status: res.status, data, headers: res.headers }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg)
}

async function runTest(name, fn) {
  try {
    await fn()
    console.log(`  ✅ ${name}`)
    passed.push(name)
  } catch (err) {
    console.log(`  ❌ ${name}: ${err.message}`)
    failed.push({ name, error: err.message })
  }
}

// ========================================================================
// PART 1 — Backend API Tests
// ========================================================================

async function main() {
  console.log('\n========================================')
  console.log('MIRRORBLACK — Backend API Tests (Part 1)')
  console.log('========================================\n')

  // --- 1.1 Health Check ---
  await runTest('1.1 — Health Check', async () => {
    const { status, data } = await request('GET', '/health')
    assert(status === 200, `Expected 200, got ${status}`)
    assert(data.status === 'ok', `Expected status 'ok', got '${data.status}'`)
    assert(data.database === 'connected', `Expected database 'connected', got '${data.database}'`)
    assert(data.environment === 'development', `Expected env 'development', got '${data.environment}'`)
    assert(data.timestamp, 'Missing timestamp')
    console.log(`    Response: ${JSON.stringify(data)}`)
  })

  // --- 1.2 Register ---
  await runTest('1.2 — Auth: Register', async () => {
    const { status, data } = await request('POST', '/api/auth/register', {
      email: 'test@mirrorblack.com',
      password: 'Test@1234'
    })
    assert(status === 201, `Expected 201, got ${status}. Body: ${JSON.stringify(data)}`)
    assert(data.message === 'Account created successfully.', `Unexpected message: ${data.message}`)
    assert(data.token, 'Missing token')
    assert(data.user, 'Missing user object')
    assert(data.user.email === 'test@mirrorblack.com', `Wrong email: ${data.user.email}`)
    assert(data.user.id, 'Missing user.id')
    assert(data.user.createdAt, 'Missing user.createdAt')
    token = data.token
    console.log(`    Token saved. User ID: ${data.user.id}`)
  })

  // --- 1.3 Register Duplicate ---
  await runTest('1.3 — Auth: Register Duplicate Email', async () => {
    const { status, data } = await request('POST', '/api/auth/register', {
      email: 'test@mirrorblack.com',
      password: 'Test@1234'
    })
    assert(status === 409, `Expected 409, got ${status}`)
    assert(data.error === 'An account with this email already exists.', `Wrong error: ${data.error}`)
  })

  // --- 1.4 Register Invalid Input ---
  await runTest('1.4 — Auth: Register Invalid Input', async () => {
    const { status, data } = await request('POST', '/api/auth/register', {
      email: 'notanemail',
      password: 'weak'
    })
    assert(status === 400, `Expected 400, got ${status}`)
    assert(data.error, 'Missing error field')
    assert(data.details && Array.isArray(data.details), 'Missing or invalid details array')
    console.log(`    Validation errors: ${data.details.map(d => d.message).join('; ')}`)
  })

  // --- 1.5 Login ---
  await runTest('1.5 — Auth: Login', async () => {
    const { status, data } = await request('POST', '/api/auth/login', {
      email: 'test@mirrorblack.com',
      password: 'Test@1234'
    })
    assert(status === 200, `Expected 200, got ${status}. Body: ${JSON.stringify(data)}`)
    assert(data.token, 'Missing token')
    token = data.token
    console.log(`    Login successful. Token refreshed.`)
  })

  // --- 1.6 Login Wrong Password ---
  await runTest('1.6 — Auth: Login Wrong Password', async () => {
    const start1 = Date.now()
    const r1 = await request('POST', '/api/auth/login', {
      email: 'test@mirrorblack.com',
      password: 'WrongPassword@1'
    })
    const time1 = Date.now() - start1

    assert(r1.status === 401, `Expected 401, got ${r1.status}`)
    assert(r1.data.error === 'Invalid credentials.', `Wrong error: ${r1.data.error}`)

    // Timing attack prevention: test wrong email too
    const start2 = Date.now()
    const r2 = await request('POST', '/api/auth/login', {
      email: 'nonexistent@example.com',
      password: 'WrongPassword@1'
    })
    const time2 = Date.now() - start2

    assert(r2.status === 401, `Wrong email: Expected 401, got ${r2.status}`)
    assert(r2.data.error === 'Invalid credentials.', `Wrong email error: ${r2.data.error}`)
    
    const timeDiff = Math.abs(time1 - time2)
    console.log(`    Wrong password: ${time1}ms, Wrong email: ${time2}ms, Diff: ${timeDiff}ms`)
    // Both should use bcrypt, so similar timing (allow up to 500ms variance)
    if (timeDiff > 500) {
      console.log(`    ⚠️  WARNING: Timing difference (${timeDiff}ms) may indicate timing vulnerability`)
    }
  })

  // --- 1.7 Get Me ---
  await runTest('1.7 — Auth: Get Me', async () => {
    const { status, data } = await request('GET', '/api/auth/me', null, token)
    assert(status === 200, `Expected 200, got ${status}`)
    assert(data.user, 'Missing user object')
    assert(data.user.id, 'Missing user.id')
    assert(data.user.email, 'Missing user.email')
    assert(data.user.createdAt, 'Missing user.createdAt')
    console.log(`    User: ${data.user.email}`)
  })

  // --- 1.8 Get Me Without Token ---
  await runTest('1.8 — Auth: Get Me Without Token', async () => {
    const { status, data } = await request('GET', '/api/auth/me')
    assert(status === 401, `Expected 401, got ${status}`)
    assert(data.error, 'Missing error message')
    console.log(`    Error: ${data.error}`)
  })

  // --- 1.9 Create Entry ---
  await runTest('1.9 — Entries: Create', async () => {
    const { status, data } = await request('POST', '/api/entries', {
      content: 'I have been thinking about starting my own business for the past six months. Every time I sit down to plan it, I get overwhelmed by the details and close my laptop.'
    }, token)
    assert(status === 201, `Expected 201, got ${status}. Body: ${JSON.stringify(data)}`)
    
    // Check response structure - spec expects { entry: {...} } but code returns { data: {...} }
    const entry = data.entry || data.data
    assert(entry, 'Missing entry/data object in response')
    assert(entry.id, 'Missing entry.id')
    assert(entry.content, 'Missing entry.content')
    assert(entry.isLocked === false, `Expected isLocked=false, got ${entry.isLocked}`)
    assert(entry.createdAt, 'Missing createdAt')
    
    entryId = entry.id
    console.log(`    Entry ID: ${entryId}`)
    console.log(`    ⚠️ Response key: ${data.entry ? '"entry"' : '"data"'} (spec expects "entry")`)
  })

  // Wait for background jobs
  console.log('\n    ⏳ Waiting 8 seconds for background embedding/classification...\n')
  await new Promise(r => setTimeout(r, 8000))

  // --- 1.10 Create Entry Too Short ---
  await runTest('1.10 — Entries: Create Too Short', async () => {
    const { status, data } = await request('POST', '/api/entries', {
      content: 'short'
    }, token)
    assert(status === 400, `Expected 400, got ${status}`)
    assert(data.error, 'Missing error')
    console.log(`    Error: ${data.error}`)
  })

  // --- 1.11 Create Entry Without Auth ---
  await runTest('1.11 — Entries: Create Without Auth', async () => {
    const { status } = await request('POST', '/api/entries', {
      content: 'This should fail.'
    })
    assert(status === 401, `Expected 401, got ${status}`)
  })

  // --- 1.12 Entries: List ---
  await runTest('1.12 — Entries: List', async () => {
    const { status, data } = await request('GET', '/api/entries', null, token)
    assert(status === 200, `Expected 200, got ${status}`)
    assert(data.entries && Array.isArray(data.entries), 'Missing or invalid entries array')
    assert(data.pagination, 'Missing pagination object')
    assert(data.pagination.page === 1, `Expected page 1, got ${data.pagination.page}`)
    assert(typeof data.pagination.total === 'number', 'Missing pagination.total')
    assert(typeof data.pagination.totalPages === 'number', 'Missing pagination.totalPages')
    console.log(`    Entries: ${data.entries.length}, Total: ${data.pagination.total}`)
  })

  // --- 1.13 Entries: List Paginated ---
  await runTest('1.13 — Entries: List Paginated', async () => {
    const { status, data } = await request('GET', '/api/entries?page=1&limit=5', null, token)
    assert(status === 200, `Expected 200, got ${status}`)
    assert(data.pagination, 'Missing pagination')
    assert(data.pagination.limit === 5, `Expected limit 5, got ${data.pagination.limit}`)
    console.log(`    Pagination: page=${data.pagination.page}, limit=${data.pagination.limit}, total=${data.pagination.total}`)
  })

  // --- 1.14 Entries: Get Single ---
  await runTest('1.14 — Entries: Get Single', async () => {
    const { status, data } = await request('GET', `/api/entries/${entryId}`, null, token)
    assert(status === 200, `Expected 200, got ${status}`)
    const entry = data.entry || data.data
    assert(entry, 'Missing entry in response')
    assert(entry.id === entryId, `ID mismatch: ${entry.id} !== ${entryId}`)
    console.log(`    Entry found. Tags: ${JSON.stringify(entry.tags || [])}`)
    console.log(`    Reflections: ${JSON.stringify(entry.reflections || [])}`)
    console.log(`    ⚠️ Response key: ${data.entry ? '"entry"' : '"data"'} (spec expects entry with tags and reflection)`)
  })

  // --- 1.15 Entries: Update ---
  await runTest('1.15 — Entries: Update', async () => {
    const { status, data } = await request('PATCH', `/api/entries/${entryId}`, {
      content: 'I have been thinking about starting my own business for the past six months. Every time I sit down to plan it, I get overwhelmed and walk away. This has happened at least twelve times.'
    }, token)
    assert(status === 200, `Expected 200, got ${status}. Body: ${JSON.stringify(data)}`)
    const entry = data.entry || data.data
    assert(entry, 'Missing entry in response')
    console.log(`    Updated successfully.`)
  })

  // --- 1.16 Update Someone Else's Entry ---
  await runTest('1.16 — Entries: Update Someone Else\'s Entry', async () => {
    // Register second user
    const regRes = await request('POST', '/api/auth/register', {
      email: 'test2@mirrorblack.com',
      password: 'Test@1234'
    })
    assert(regRes.status === 201, `2nd register: Expected 201, got ${regRes.status}. Body: ${JSON.stringify(regRes.data)}`)
    token2 = regRes.data.token

    // Try to update with second user's token
    const { status } = await request('PATCH', `/api/entries/${entryId}`, {
      content: 'Hacked entry content.'
    }, token2)
    assert(status === 403 || status === 404, `Expected 403 or 404, got ${status}`)
    console.log(`    Correctly blocked with ${status}`)
  })

  // --- 1.17 Entries: Delete ---
  await runTest('1.17 — Entries: Delete', async () => {
    const { status } = await request('DELETE', `/api/entries/${entryId}`, null, token)
    assert(status === 204, `Expected 204, got ${status}`)

    // Verify deleted
    const { status: getStatus } = await request('GET', `/api/entries/${entryId}`, null, token)
    assert(getStatus === 404, `Deleted entry: Expected 404, got ${getStatus}`)
    console.log(`    Deleted and verified 404 on re-fetch`)
  })

  // --- 1.18 Reflection: Generate ---
  await runTest('1.18 — Reflection: Generate', async () => {
    // Create a new entry first
    const createRes = await request('POST', '/api/entries', {
      content: 'I keep saying I will start working out but every Monday I find an excuse. Last week it was rain. This week it was a headache. I have been doing this for three months straight.'
    }, token)
    assert(createRes.status === 201, `Create: Expected 201, got ${createRes.status}`)
    reflectionEntryId = (createRes.data.entry || createRes.data.data).id

    // Wait for embedding to generate
    console.log('    ⏳ Waiting 8 seconds for embedding...')
    await new Promise(r => setTimeout(r, 8000))

    // Generate reflection
    const { status, data } = await request('POST', `/api/reflect/${reflectionEntryId}`, null, token)
    assert(status === 201, `Expected 201, got ${status}. Body: ${JSON.stringify(data)}`)
    
    const reflection = data.reflection || data.data
    assert(reflection, 'Missing reflection in response')
    assert(reflection.content, 'Missing reflection.content')
    assert(reflection.question, 'Missing reflection.question')

    // Verify AI behavior per spec
    const forbiddenWords = ['good', 'great', 'proud', 'amazing', 'understandable', 'valid', 'normal', 'okay', 'growth', 'journey', 'healing']
    const contentLower = reflection.content.toLowerCase()
    const questionLower = reflection.question.toLowerCase()
    
    const foundForbidden = forbiddenWords.filter(w => contentLower.includes(w) || questionLower.includes(w))
    if (foundForbidden.length > 0) {
      console.log(`    ⚠️ WARNING: Forbidden words found: ${foundForbidden.join(', ')}`)
    }

    // Question must end with ?
    assert(reflection.question.trim().endsWith('?'), `Question doesn't end with '?': ${reflection.question}`)

    // No exclamation marks
    assert(!reflection.content.includes('!'), `Content contains '!': ${reflection.content}`)
    assert(!reflection.question.includes('!'), `Question contains '!': ${reflection.question}`)

    // Under 250 words
    const wordCount = reflection.content.split(/\s+/).length
    assert(wordCount <= 250, `Content is ${wordCount} words (max 250)`)

    console.log(`    Reflection content (${wordCount} words): "${reflection.content.substring(0, 100)}..."`)
    console.log(`    Question: "${reflection.question}"`)
    console.log(`    ⚠️ Response key: ${data.reflection ? '"reflection"' : '"data"'}`)
  })

  // --- 1.19 Reflection: Generate Duplicate ---
  await runTest('1.19 — Reflection: Generate Duplicate', async () => {
    const { status, data } = await request('POST', `/api/reflect/${reflectionEntryId}`, null, token)
    assert(status === 409, `Expected 409, got ${status}`)
    assert(data.error, 'Missing error message')
    console.log(`    Error: ${data.error}`)
  })

  // --- 1.20 Reflection: Get ---
  await runTest('1.20 — Reflection: Get', async () => {
    const { status, data } = await request('GET', `/api/reflect/${reflectionEntryId}`, null, token)
    assert(status === 200, `Expected 200, got ${status}`)
    const reflection = data.reflection || data.data
    assert(reflection, 'Missing reflection')
    assert(reflection.content, 'Missing content')
    assert(reflection.question, 'Missing question')
    console.log(`    Reflection retrieved successfully`)
  })

  // --- 1.21 Rate Limit Test ---
  await runTest('1.21 — Rate Limit Test', async () => {
    console.log('    Sending 11 rapid login requests...')
    const results = []
    for (let i = 0; i < 11; i++) {
      const { status } = await request('POST', '/api/auth/login', {
        email: 'test@mirrorblack.com',
        password: 'Test@1234'
      })
      results.push(status)
    }
    console.log(`    Statuses: ${results.join(', ')}`)
    const has429 = results.includes(429)
    assert(has429, `Expected at least one 429 in 11 requests. Got: ${results.join(', ')}`)
    console.log(`    Rate limiting confirmed.`)
  })

  // ========================================================================
  // SUMMARY
  // ========================================================================
  console.log('\n========================================')
  console.log(`RESULTS: ${passed.length} passed, ${failed.length} failed`)
  console.log('========================================')
  
  if (failed.length > 0) {
    console.log('\nFailed tests:')
    failed.forEach(f => console.log(`  ❌ ${f.name}: ${f.error}`))
  }

  // Report issues found
  console.log('\n========================================')
  console.log('ISSUES / SPEC MISMATCHES DETECTED:')
  console.log('========================================')
  console.log('1. Backend returns { data: entry } but spec expects { entry: {...} }')
  console.log('2. Check response key consistency across all endpoints')
  console.log('3. Rate limiting may be hit during sequential tests due to global limiter')
  console.log('')
}

main().catch(err => {
  console.error('Fatal error:', err)
  process.exit(1)
})
