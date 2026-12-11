process.env.CLUB_DB = process.env.CLUB_DB || ':memory:'

const { callGemini, getGeminiConfig } = await import('../src/ai.mjs')

async function main() {
  const { apiKey, model } = getGeminiConfig()
  if (!apiKey) {
    console.log('BLOCKED: GEMINI_API_KEY is not set in the environment. Live Gemini smoke test was not executed.')
    return
  }

  try {
    const res = await callGemini(
      'You are an advisory college event planning assistant. Reply concisely.',
      'Reply with one short sentence confirming you can advise on college event planning.'
    )
    console.log(
      `PASS: Live Gemini smoke test succeeded (model=${res.model}, finishReason=${res.finishReason}, chars=${res.text.length})`
    )
  } catch (error) {
    const status = error?.status || 'UNKNOWN'
    const message = String(error?.message || 'Unknown error')
    console.error(`FAIL: Live Gemini smoke test failed (status=${status}, model=${model}, message=${message})`)
    process.exitCode = 1
  }
}

await main()
