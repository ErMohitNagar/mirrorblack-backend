/**
 * MIRRORBLACK — AI Integration Test: Embedding Generation (Test 2.1)
 * Run: node test/embedding.test.js
 */
require('dotenv').config()
const { generateEmbedding } = require('../src/services/ai.service')

async function test() {
  console.log('=== Test 2.1 — Embedding Generation ===\n')
  
  const text = "I keep telling myself I will start tomorrow."
  console.log(`Input: "${text}"`)
  
  const embedding = await generateEmbedding(text)

  console.log('Embedding dimensions:', embedding.length) // Should be 512
  console.log('First 5 values:', embedding.slice(0, 5))
  console.log('All values are numbers:', embedding.every(v => typeof v === 'number'))
  
  // Assertions
  if (embedding.length !== 512) {
    console.log(`\n❌ FAIL: Expected 512 dimensions, got ${embedding.length}`)
    process.exit(1)
  }
  if (!embedding.every(v => typeof v === 'number')) {
    console.log('\n❌ FAIL: Not all values are numbers')
    process.exit(1)
  }
  
  console.log('\n✅ PASS: 384-dimension array of numbers generated')
}

test().catch(err => {
  console.error('❌ FAIL:', err.message)
  process.exit(1)
})
