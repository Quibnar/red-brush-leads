/**
 * One-off: generate a Google Ads API refresh token for a DESKTOP OAuth client.
 * ---------------------------------------------------------------------------
 * Runs the loopback consent flow (no redirect URI to register). You authorize
 * once as a user who can see the Ads account; it prints a refresh token you
 * store as the GOOGLE_ADS_REFRESH_TOKEN secret. Node 18+ (uses global fetch).
 *
 * Usage:
 *   node scripts/get-ads-refresh-token.mjs path/to/client_secret_xxx.json
 *
 * It opens (or prints) a Google consent URL. Approve with the Google account
 * that has access to the Red Brush Ads account. The code comes back to a local
 * server and is exchanged for the refresh token.
 *
 * SECURITY: do not commit the client JSON or the printed token. After you've
 * set the secret, you can delete this file.
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { exec } from 'node:child_process';

const ADS_SCOPE = 'https://www.googleapis.com/auth/adwords';

const jsonPath = process.argv[2];
if (!jsonPath) { console.error('Usage: node scripts/get-ads-refresh-token.mjs <client_secret.json>'); process.exit(1); }

const raw = JSON.parse(readFileSync(jsonPath, 'utf8'));
const cfg = raw.installed || raw.web;
if (!cfg?.client_id || !cfg?.client_secret) { console.error('Could not find client_id/client_secret in that JSON (expected an "installed" desktop client).'); process.exit(1); }
const { client_id, client_secret } = cfg;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1`);
  const code = url.searchParams.get('code');
  const err = url.searchParams.get('error');
  if (!code && !err) { res.end('waiting…'); return; }
  res.setHeader('Content-Type', 'text/html');
  if (err) { res.end(`<h2>Authorization failed: ${err}</h2>`); console.error('error:', err); server.close(); process.exit(1); }

  try {
    const body = new URLSearchParams({
      code, client_id, client_secret,
      redirect_uri: `http://127.0.0.1:${port}`,
      grant_type: 'authorization_code',
    });
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
    });
    const tok = await r.json();
    if (!tok.refresh_token) {
      res.end('<h2>No refresh token returned.</h2><p>Re-run and make sure to approve with prompt=consent.</p>');
      console.error('Response had no refresh_token:', tok);
    } else {
      res.end('<h2>Done. You can close this tab.</h2><p>Refresh token printed in your terminal.</p>');
      console.log('\n==================  REFRESH TOKEN  ==================\n');
      console.log(tok.refresh_token);
      console.log('\n=====================================================');
      console.log('\nNext: firebase functions:secrets:set GOOGLE_ADS_REFRESH_TOKEN  (paste the token above)\n');
    }
  } catch (e) {
    res.end('<h2>Token exchange failed.</h2>');
    console.error(e);
  } finally {
    server.close();
  }
});

let port;
server.listen(0, '127.0.0.1', () => {
  port = server.address().port;
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.searchParams.set('client_id', client_id);
  auth.searchParams.set('redirect_uri', `http://127.0.0.1:${port}`);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('scope', ADS_SCOPE);
  auth.searchParams.set('access_type', 'offline');
  auth.searchParams.set('prompt', 'consent');
  const u = auth.toString();
  console.log('\nOpen this URL and approve (with the account that can see the Ads account):\n');
  console.log(u + '\n');
  // best-effort auto-open on Windows/macOS/Linux
  const opener = process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`;
  exec(opener, () => {});
});
