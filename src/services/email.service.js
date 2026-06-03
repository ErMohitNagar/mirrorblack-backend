const { withRetry } = require('../utils/retry')

// ==================== CONFIG ====================

const CONFIG = {
  retry: {
    maxAttempts: 3,
    baseDelay: 1000
  }
}

// ==================== ENV GUARD ====================

const assertEnv = (...keys) => {
  const missing = keys.filter(key => !process.env[key])
  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}`)
  }
}

// ==================== EMAIL TEMPLATE ====================

const buildOtpTemplate = (otp) => {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>MIRRORBLACK — Verification</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      background-color: #0a0a0a;
      color: #e8e8e8;
      font-family: 'Courier New', Courier, monospace;
      padding: 48px 24px;
    }
    .container { max-width: 480px; margin: 0 auto; }
    .brand {
      font-size: 13px;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: #888888;
      margin-bottom: 48px;
    }
    .otp-label {
      font-size: 12px;
      letter-spacing: 0.15em;
      text-transform: uppercase;
      color: #888888;
      margin-bottom: 16px;
    }
    .otp-code {
      font-size: 48px;
      font-weight: 400;
      letter-spacing: 0.3em;
      color: #e8e8e8;
      margin-bottom: 32px;
    }
    .divider {
      border: none;
      border-top: 1px solid #1e1e1e;
      margin-bottom: 32px;
    }
    .expiry { font-size: 13px; color: #888888; margin-bottom: 12px; }
    .warning { font-size: 13px; color: #888888; }
    .footer { margin-top: 64px; font-size: 11px; color: #444444; }
  </style>
</head>
<body>
  <div class="container">
    <p class="brand">MIRRORBLACK</p>
    <p class="otp-label">Verification Code</p>
    <p class="otp-code">${otp}</p>
    <hr class="divider" />
    <p class="expiry">This code expires in 10 minutes.</p>
    <p class="warning">If you did not request this, ignore this email.</p>
    <p class="footer">This is an automated message. Do not reply.</p>
  </div>
</body>
</html>
  `.trim()
}

// ==================== SEND OTP EMAIL ====================

const sendOtpEmail = async (toEmail, otp) => {
  if (!toEmail || typeof toEmail !== 'string') {
    throw new Error('sendOtpEmail requires a valid email address.')
  }
  if (!otp || typeof otp !== 'string') {
    throw new Error('sendOtpEmail requires a valid OTP string.')
  }

  assertEnv('BREVO_API_KEY', 'BREVO_SENDER_EMAIL')

  // MOCK FOR TESTING
  if (process.env.BREVO_API_KEY === 'xkeysib-demo-key-replace-me') {
    console.log(`[Email MOCK] OTP ${otp} "sent" to ${toEmail}`)
    return true
  }

  return withRetry(async () => {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'accept': 'application/json',
        'api-key': process.env.BREVO_API_KEY,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        sender: {
          name: process.env.BREVO_SENDER_NAME || 'MIRRORBLACK',
          email: process.env.BREVO_SENDER_EMAIL
        },
        to: [{ email: toEmail }],
        subject: `${otp} — Your MIRRORBLACK verification code`,
        htmlContent: buildOtpTemplate(otp),
        textContent: `Your MIRRORBLACK verification code is: ${otp}\n\nThis code expires in 10 minutes.\n\nIf you did not request this, ignore this email.`
      })
    })

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}))
      throw new Error(
          `Brevo API error ${response.status}: ${errorBody?.message || response.statusText}`
      )
    }

    const data = await response.json()
    console.log(`[Email] OTP sent to ${toEmail} — messageId: ${data.messageId}`)
    return true

  }, 'Email', CONFIG.retry)
}

// ==================== EXPORTS ====================

module.exports = { sendOtpEmail }