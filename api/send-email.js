/**
 * api/send-email.js
 * Vercel Serverless Function to proxy email sending via Resend.
 * Server-side credentials only; enforces origin allowlist and payload validation.
 */

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RECIPIENTS = 5;
const MAX_SUBJECT_CHARS = 250;
const MAX_HTML_BYTES = 512 * 1024;

function resolveAllowedOrigin(req) {
  const configured = (process.env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  const requestOrigin = req.headers?.origin || '';
  const host = req.headers?.['x-forwarded-host'] || req.headers?.host || '';

  if (configured.length > 0) {
    return configured.includes(requestOrigin) ? requestOrigin : configured[0];
  }

  if (requestOrigin && host) {
    try {
      const originHost = new URL(requestOrigin).host;
      if (originHost === host) return requestOrigin;
    } catch {
      // ignore malformed Origin
    }
  }

  return host ? `https://${host}` : '';
}

export default async function handler(req, res) {
  const allowedOrigin = resolveAllowedOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-Requested-With, Accept, Content-Type, Authorization'
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const requestOrigin = req.headers?.origin || '';
  if (allowedOrigin && requestOrigin && requestOrigin !== allowedOrigin) {
    return res.status(403).json({ error: 'Forbidden origin.' });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ error: 'Malformed JSON body.' });
      }
    }

    const { to, subject, html, from, replyTo } = body || {};

    if (!to) {
      return res.status(400).json({ error: 'Missing recipient email address (to).' });
    }
    const recipients = (Array.isArray(to) ? to : [String(to)]).map((r) => String(r || '').trim()).filter(Boolean);
    if (recipients.length === 0 || recipients.length > MAX_RECIPIENTS || recipients.some((r) => !EMAIL_REGEX.test(r))) {
      return res.status(400).json({ error: 'Invalid or excessive recipient email addresses.' });
    }

    if (!subject || typeof subject !== 'string' || subject.trim().length > MAX_SUBJECT_CHARS) {
      return res.status(400).json({ error: 'Invalid or missing email subject.' });
    }
    if (!html || typeof html !== 'string' || Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) {
      return res.status(400).json({ error: 'Missing or oversized email HTML content.' });
    }

    // Read Resend API key strictly from server environment variables (never accept client apiKey)
    const resendKey = process.env.RESEND_API_KEY || process.env.VITE_RESEND_API_KEY;

    if (!resendKey || !resendKey.trim()) {
      return res.status(500).json({ error: 'Server email provider API key is not configured.' });
    }

    const senderEmail =
      process.env.RESEND_FROM_EMAIL ||
      process.env.VITE_RESEND_FROM_EMAIL ||
      (typeof from === 'string' && from.includes('@') ? from.trim() : null) ||
      'onboarding@resend.dev';

    const payload = {
      from: senderEmail,
      to: recipients,
      subject: subject.trim(),
      html,
    };

    const hrReplyTo =
      (typeof replyTo === 'string' && EMAIL_REGEX.test(replyTo.trim()) ? replyTo.trim() : null) ||
      process.env.HR_EMAIL ||
      process.env.VITE_HR_EMAIL ||
      'hrtosbs@gmail.com';
    if (hrReplyTo) {
      payload.reply_to = hrReplyTo;
    }

    const resendResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${resendKey.trim()}`,
      },
      body: JSON.stringify(payload),
    });

    const data = await resendResponse.json().catch(() => ({}));

    if (!resendResponse.ok) {
      const errorMsg = data?.message || data?.error?.message || `Resend API returned error status ${resendResponse.status}`;
      return res.status(resendResponse.status).json({
        error: errorMsg,
        details: data,
      });
    }

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (err) {
    console.error('Vercel /api/send-email Error:', err);
    return res.status(500).json({
      error: err.message || 'Internal server error while sending email.',
    });
  }
}
