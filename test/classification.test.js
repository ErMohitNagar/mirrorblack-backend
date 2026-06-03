/**
 * MIRRORBLACK — AI Integration Test: Classification (Test 2.2)
 * Run: node test/classification.test.js
 */
require('dotenv').config()
const { classifyEntry } = require('../src/services/ai.service')

async function test() {
  console.log('=== Test 2.2 — Classification Test ===\n')
  
  const content = `I want to start a business but I'm afraid of failing. 
  I told myself last year I would do it. I never did. 
  I believe I'm not smart enough for it.`
  
  console.log(`Input: "${content.trim()}"`)
  
  const tags = await classifyEntry(content)
  console.log('\nTags:', JSON.stringify(tags, null, 2))
  
  // Check expected categories
  const categories = tags.map(t => t.category)
  const hasIntent = categories.includes('INTENT')
  const hasFear = categories.includes('FEAR')
  const hasBelief = categories.includes('BELIEF')
  const hasOutcome = categories.includes('OUTCOME')
  
  console.log('\n--- Assertions ---')
  console.log(`Has INTENT: ${hasIntent} ${hasIntent ? '✅' : '❌'}`)
  console.log(`Has FEAR: ${hasFear} ${hasFear ? '✅' : '❌'}`)
  console.log(`Has BELIEF: ${hasBelief} ${hasBelief ? '✅' : '❌'}`)
  console.log(`No OUTCOME: ${!hasOutcome} ${!hasOutcome ? '✅' : '❌ (unexpected OUTCOME found)'}`)
  
  // Verify tag structure
  const allValid = tags.every(t => 
    typeof t.category === 'string' && 
    typeof t.label === 'string' &&
    ['INTENT', 'BELIEF', 'FEAR', 'OUTCOME'].includes(t.category)
  )
  console.log(`All tags valid: ${allValid} ${allValid ? '✅' : '❌'}`)
  
  if (!hasIntent || !hasFear || !hasBelief || hasOutcome || !allValid) {
    console.log('\n❌ PARTIAL FAIL — See individual checks above')
  } else {
    console.log('\n✅ PASS: INTENT, FEAR, and BELIEF tags detected. No OUTCOME.')
  }
}

test().catch(err => {
  console.error('❌ FAIL:', err.message)
  process.exit(1)
})
