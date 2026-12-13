import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Local dev middleware to handle /api/send-email during `npm run dev`
const localEmailDevPlugin = (serverEnv) => ({
  name: 'local-email-dev-plugin',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (req.url === '/api/send-email' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => {
          body += chunk;
          if (body.length > 600 * 1024) {
            req.destroy();
          }
        });
        req.on('end', async () => {
          try {
            const parsed = JSON.parse(body || '{}');
            // Use server environment variables only (never accept client apiKey)
            const apiKey =
              serverEnv.RESEND_API_KEY ||
              serverEnv.VITE_RESEND_API_KEY ||
              process.env.RESEND_API_KEY ||
              process.env.VITE_RESEND_API_KEY;

            if (!apiKey || !apiKey.trim()) {
              res.setHeader('Content-Type', 'application/json');
              res.statusCode = 500;
              res.end(JSON.stringify({ error: 'Server email provider API key is not configured.' }));
              return;
            }

            const recipients = (Array.isArray(parsed.to) ? parsed.to : [parsed.to])
              .map(r => String(r || '').trim())
              .filter(Boolean);
            if (!recipients.length || recipients.length > 5 || !parsed.subject || !parsed.html) {
              res.setHeader('Content-Type', 'application/json');
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Invalid recipient, subject, or HTML content.' }));
              return;
            }

            const payload = {
              from: parsed.from || 'onboarding@resend.dev',
              to: recipients,
              subject: String(parsed.subject).trim(),
              html: String(parsed.html),
            };

            if (parsed.replyTo) {
              payload.reply_to = parsed.replyTo;
            }

            const response = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey.trim()}`,
              },
              body: JSON.stringify(payload),
            });

            const data = await response.json().catch(() => ({}));
            res.setHeader('Content-Type', 'application/json');
            res.statusCode = response.status;
            res.end(
              JSON.stringify(
                response.ok
                  ? { success: true, data }
                  : { error: data?.message || 'Resend error', details: data }
              )
            );
          } catch (err) {
            res.setHeader('Content-Type', 'application/json');
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err.message || 'Server error' }));
          }
        });
      } else {
        next();
      }
    });
  },
});

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), localEmailDevPlugin(env)],
  };
});
