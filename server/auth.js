const crypto = require('crypto');
const express = require('express');
const config = require('./config');

/* ---------- PKCE helpers ---------- */

function generatePKCE() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto
    .createHash('sha256')
    .update(verifier)
    .digest('base64url');
  return { verifier, challenge };
}

/* ---------- Google token helpers ---------- */

function buildAuthUrl(codeChallenge, state) {
  const params = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID,
    redirect_uri: config.GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: config.SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
  });
  return `${config.GOOGLE_AUTH_URL}?${params}`;
}

async function exchangeCode(code, codeVerifier) {
  const res = await fetch(config.GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.GOOGLE_CLIENT_ID,
      client_secret: config.GOOGLE_CLIENT_SECRET,
      redirect_uri: config.GOOGLE_REDIRECT_URI,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    }),
  });
  return res.json();
}

/* ---------- Android PKCE state encryption ----------
 * For Android flows, the PKCE verifier is encrypted into the OAuth `state`
 * parameter using AES-256-GCM.  This is fully stateless — no server-side Map,
 * no cross-process dependencies, no in-flight state that a restart or a
 * second server instance could lose.
 *
 * Layout (all base64url):  IV(12) || TAG(16) || CT(JSON({v, exp}))
 *
 * The key is derived from COOKIE_SECRET, so a forged state from a different
 * server would fail authentication on decrypt.
 */
function _androidKey() {
  return crypto.createHash('sha256').update(config.COOKIE_SECRET).digest();
}

function buildAndroidState(verifier, app) {
  const key = _androidKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = JSON.stringify({ v: verifier, app: app || 'waymark', exp: Date.now() + 10 * 60 * 1000 });
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString('base64url');
}

function parseAndroidStateMeta(state) {
  if (!state) return null;
  try {
    const buf = Buffer.from(state, 'base64url');
    if (buf.length < 29) return null; // 12 + 16 + at least 1 byte CT
    const iv  = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const ct  = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', _androidKey(), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    const obj = JSON.parse(plain);
    if (!obj.v || obj.exp < Date.now()) return null;
    return { verifier: obj.v, app: obj.app || 'waymark' };
  } catch {
    return null;
  }
}

function parseAndroidState(state) {
  const meta = parseAndroidStateMeta(state);
  return meta ? meta.verifier : null;
}

/* ---------- Stateless mobile refresh-token sealing ----------
 * Used by native companion apps (e.g. Blink the End on Android) whose
 * WebView cannot share httpOnly cookies with the system browser. The
 * Google refresh_token is encrypted with AES-256-GCM using COOKIE_SECRET
 * so no server-side session store is needed across cluster nodes. */
function sealMobileRefresh(refreshToken) {
  if (!refreshToken || typeof refreshToken !== 'string') return '';
  const key = _androidKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = JSON.stringify({ rt: refreshToken, iat: Date.now() });
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString('base64url');
}

function unsealMobileRefresh(blob) {
  if (!blob || typeof blob !== 'string') return null;
  try {
    const buf = Buffer.from(blob, 'base64url');
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const ct = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', _androidKey(), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    const obj = JSON.parse(plain);
    return obj && typeof obj.rt === 'string' && obj.rt ? obj.rt : null;
  } catch {
    return null;
  }
}

const MOBILE_REFRESH_ORIGINS = new Set([
  'https://blinktheend.local',
  'https://swiftirons.com',
  'capacitor://localhost',
  'blink://',
]);

function applyMobileCors(req, res) {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return;
  let allowed = MOBILE_REFRESH_ORIGINS.has(origin) || Boolean(isAllowedBridgeOrigin(origin));
  if (!allowed) {
    try {
      const u = new URL(origin);
      allowed = (u.protocol === 'http:' || u.protocol === 'https:') && LOOPBACK_HOSTS.has(u.hostname);
    } catch {
      allowed = false;
    }
  }
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Vary', 'Origin');
  }
}

/* ---------- Android nonce store ----------
 * After /auth/callback completes for an Android-initiated flow, the refresh
 * token is stashed here keyed by a one-time nonce so the WebView can claim
 * it via /auth/exchange without the token ever appearing in a URL or cookie
 * visible to the system browser.  Entries expire after 5 minutes.
 */
const _androidNonces = new Map(); // nonce → { refreshToken, expiry }
const NONCE_TTL_MS = 5 * 60 * 1000;

function storeAndroidNonce(refreshToken) {
  const nonce = crypto.randomBytes(24).toString('base64url');
  _androidNonces.set(nonce, { refreshToken, expiry: Date.now() + NONCE_TTL_MS });
  // Lazily evict expired entries
  for (const [k, v] of _androidNonces) {
    if (v.expiry < Date.now()) _androidNonces.delete(k);
  }
  return nonce;
}

function consumeAndroidNonce(nonce) {
  const entry = _androidNonces.get(nonce);
  if (!entry) return null;
  _androidNonces.delete(nonce);
  if (entry.expiry < Date.now()) return null;
  return entry.refreshToken;
}

async function refreshAccessToken(refreshToken) {
  const res = await fetch(config.GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: config.GOOGLE_CLIENT_ID,
      client_secret: config.GOOGLE_CLIENT_SECRET,
      grant_type: 'refresh_token',
    }),
  });
  return res.json();
}

/* ---------- Cookie options ---------- */

const isSecure = config.NODE_ENV === 'production';

const REFRESH_COOKIE_OPTS = {
  httpOnly: true,
  secure: isSecure,
  sameSite: 'lax',
  path: (config.BASE_PATH || '') + '/auth',
  maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
};

const SHORT_COOKIE_OPTS = {
  httpOnly: true,
  secure: isSecure,
  sameSite: 'lax',
  path: (config.BASE_PATH || '') + '/',
  maxAge: 10 * 60 * 1000, // 10 minutes
};

/* ---------- Cross-origin auth bridge & returnTo helpers ---------- */

const RETURN_TO_RE = /^\/(?!\/)[A-Za-z0-9/_~.%+-]*(\?[A-Za-z0-9_=&%.+-]*)?$/;
const ALLOWED_BRIDGE_ORIGINS = new Set([
  'https://swiftirons.com',
  'https://tekjanson.github.io',
  'https://pocket-cloud.local:8443',
  'http://pocket-cloud.local:8080',
  'https://pocket-cloud.local',
  'http://pocket-cloud.local',
]);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);

function sanitizeReturnTo(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > 512) return null;
  if (s.includes('\\') || s.includes('..') || s.includes(':')) return null;
  if (/[\x00-\x1f\x7f]/.test(s)) return null;
  if (!RETURN_TO_RE.test(s)) return null;
  return s;
}

function sanitizeBridgeReturnUrl(raw, expectedOrigin) {
  if (typeof raw !== 'string' || !expectedOrigin) return null;
  let parsed;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.origin !== expectedOrigin) return null;
  if (isAllowedBridgeOrigin(parsed.origin) !== expectedOrigin) return null;
  return parsed.origin + parsed.pathname + parsed.search;
}

function isAllowedBridgeOrigin(origin) {
  if (typeof origin !== 'string' || !origin.trim()) return null;
  let parsed;
  try {
    parsed = new URL(origin.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (ALLOWED_BRIDGE_ORIGINS.has(parsed.origin)) return parsed.origin;
  if (LOOPBACK_HOSTS.has(parsed.hostname)) return parsed.origin;
  return null;
}

function sendBridgeHtml(res, targetOrigin, payload, returnUrl) {
  const safePayload = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeOrigin = JSON.stringify(targetOrigin).replace(/</g, '\\u003c');
  const safeReturnUrl = JSON.stringify(returnUrl || '').replace(/</g, '\\u003c');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    '<!doctype html><html lang="en"><head><meta charset="utf-8" />' +
    '<title>Waymark Sign-In</title></head>' +
    '<body><p>Signed in to Waymark. You may close this window.</p>' +
    '<script>(function(){var p=' + safePayload + ',o=' + safeOrigin + ',r=' + safeReturnUrl + ';' +
    'try{if(window.opener){window.opener.postMessage(p,o);try{window.close();}catch(e){}return;}}catch(e){}' +
    'if(r&&p&&p.blob){window.location.replace(r+"#waymark_blob="+encodeURIComponent(p.blob));return;}' +
    'if(r&&p&&p.type==="waymark_auth_error"){window.location.replace(r+"#waymark_auth_error");}})();</script>' +
    '</body></html>'
  );
}

function parseBridgeReturnTo(returnTo, bridgePrefix) {
  if (!returnTo || !returnTo.startsWith(bridgePrefix)) return null;
  try {
    const u = new URL('https://local.invalid' + returnTo);
    const targetOrigin = isAllowedBridgeOrigin(u.searchParams.get('origin'));
    if (!targetOrigin) return null;
    const mode = u.searchParams.get('mode') === 'redirect' ? 'redirect' : 'popup';
    const returnUrl = sanitizeBridgeReturnUrl(u.searchParams.get('returnUrl'), targetOrigin);
    return { targetOrigin, returnUrl, mode };
  } catch {
    return null;
  }
}

function deliverBridgeSuccess(res, { targetOrigin, returnUrl, mode, accessToken, expiresIn, tokenType, refreshToken }) {
  const blob = refreshToken ? sealMobileRefresh(refreshToken) : '';
  if (mode === 'redirect' && returnUrl && blob) {
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(`${returnUrl}#waymark_blob=${encodeURIComponent(blob)}`);
  }
  return sendBridgeHtml(
    res,
    targetOrigin,
    {
      type: 'waymark_auth_token',
      access_token: accessToken,
      expires_in: expiresIn || 3600,
      token_type: tokenType || 'Bearer',
      blob,
    },
    returnUrl
  );
}

/* ---------- Route handler ---------- */

function setupAuth(app) {
  const bp = config.BASE_PATH || '';

  /* --- GET /auth/login --- */
  app.get('/auth/login', (req, res) => {
    const returnTo = sanitizeReturnTo(req.query.returnTo);
    const bridgePrefix = bp + '/auth/bridge';
    const isBlinkMobile = req.query.app === 'blink';

    if (config.WAYMARK_LOCAL) {
      if (isBlinkMobile) {
        const blob = sealMobileRefresh('mock-refresh-token');
        return res.redirect(`blinktheend://auth_success?blob=${encodeURIComponent(blob)}`);
      }
      res.cookie('waymark_refresh', 'mock-refresh-token', REFRESH_COOKIE_OPTS);
      if (returnTo) {
        return res.redirect(
          returnTo.startsWith(bridgePrefix) ? returnTo : returnTo + '#waymark_auth_success'
        );
      }
      return res.redirect(bp + '/#auth_success');
    }

    const { verifier, challenge } = generatePKCE();

    // Detect the Android WebView from its custom User-Agent string (set by
    // MainActivity) or from the explicit ?android=1 query param (set by
    // auth.js when window.Android is present).  The UA check is authoritative
    // and works even if the frontend code hasn't been updated.
    const ua = req.headers['user-agent'] || '';
    const isAndroid = !!req.query.android || ua.includes('WaymarkAndroid');

    if (isBlinkMobile) {
      const state = buildAndroidState(verifier, 'blink');
      res.redirect(buildAuthUrl(challenge, state));
    } else if (isAndroid) {
      // Encrypt the PKCE verifier into the state parameter so /auth/callback
      // can recover it without any server-side storage or cookies.
      // The system browser will forward this opaque state to Google and back.
      const state = buildAndroidState(verifier, 'waymark');
      res.redirect(buildAuthUrl(challenge, state));
    } else {
      // Web flow: store PKCE in short-lived httpOnly cookies (same browser).
      const state = crypto.randomBytes(16).toString('hex');
      res.cookie('pkce_verifier', verifier, SHORT_COOKIE_OPTS);
      res.cookie('oauth_state', state, SHORT_COOKIE_OPTS);
      if (returnTo) {
        res.cookie('oauth_return_to', returnTo, SHORT_COOKIE_OPTS);
      } else {
        res.clearCookie('oauth_return_to', { path: bp + '/' });
      }
      res.redirect(buildAuthUrl(challenge, state));
    }
  });

  /* --- GET /auth/callback --- */
  app.get('/auth/callback', async (req, res) => {
    if (config.WAYMARK_LOCAL) {
      return res.redirect(bp + '/');
    }

    const { code, state, error } = req.query;
    const bridgePrefix = bp + '/auth/bridge';
    const returnTo = sanitizeReturnTo(req.cookies.oauth_return_to);
    const bridgeMeta = parseBridgeReturnTo(returnTo, bridgePrefix);
    res.clearCookie('oauth_return_to', { path: bp + '/' });

    if (error) {
      console.error('OAuth error:', error);
      if (bridgeMeta && bridgeMeta.mode === 'redirect' && bridgeMeta.returnUrl) {
        return res.redirect(`${bridgeMeta.returnUrl}#waymark_auth_error`);
      }
      if (returnTo && !returnTo.startsWith(bridgePrefix)) {
        return res.redirect(returnTo + '#waymark_auth_error');
      }
      return res.redirect(bp + '/#auth_error');
    }

    // Resolve the PKCE verifier.
    // Android flow: the verifier is encrypted inside the state parameter itself
    //   (stateless, no server-side storage — survives restarts and works across
    //   any number of server instances).
    // Web flow: verifier lives in short-lived httpOnly cookies.
    let codeVerifier = null;
    let isAndroidFlow = false;
    let androidApp = 'waymark';

    const androidMeta = parseAndroidStateMeta(state);
    if (androidMeta) {
      codeVerifier = androidMeta.verifier;
      androidApp = androidMeta.app || 'waymark';
      isAndroidFlow = true;
    } else {
      const savedState = req.cookies.oauth_state;
      codeVerifier = req.cookies.pkce_verifier;
      res.clearCookie('pkce_verifier', { path: bp + '/' });
      res.clearCookie('oauth_state', { path: bp + '/' });

      if (!code || !state || state !== savedState || !codeVerifier) {
        return res.status(400).send('Invalid OAuth callback — missing or mismatched parameters.');
      }
    }

    if (!code || !codeVerifier) {
      return res.status(400).send('Invalid OAuth callback — missing or mismatched parameters.');
    }

    try {
      const tokens = await exchangeCode(code, codeVerifier);

      if (tokens.error) {
        console.error('Token exchange error:', tokens);
        if (isAndroidFlow) {
          return res.redirect(androidApp === 'blink' ? 'blinktheend://auth_error' : 'com.waymark.app://auth_error');
        }
        if (bridgeMeta && bridgeMeta.mode === 'redirect' && bridgeMeta.returnUrl) {
          return res.redirect(`${bridgeMeta.returnUrl}#waymark_auth_error`);
        }
        if (returnTo && !returnTo.startsWith(bridgePrefix)) {
          return res.redirect(returnTo + '#waymark_auth_error');
        }
        return res.redirect(bp + '/#auth_error');
      }

      if (isAndroidFlow) {
        if (androidApp === 'blink') {
          const blob = tokens.refresh_token ? sealMobileRefresh(tokens.refresh_token) : '';
          return res.redirect(`blinktheend://auth_success?blob=${encodeURIComponent(blob)}`);
        }
        // The callback ran in the system browser — its cookies won't be in the
        // WebView's session.  Stash the refresh token behind a one-time nonce
        // and redirect back to the app; the WebView claims it via /auth/exchange.
        const nonce = tokens.refresh_token ? storeAndroidNonce(tokens.refresh_token) : '';
        return res.redirect(`com.waymark.app://auth_success?nonce=${encodeURIComponent(nonce)}`);
      }

      if (tokens.refresh_token) {
        res.cookie('waymark_refresh', tokens.refresh_token, REFRESH_COOKIE_OPTS);
      }

      if (bridgeMeta && tokens.access_token) {
        return deliverBridgeSuccess(res, {
          targetOrigin: bridgeMeta.targetOrigin,
          returnUrl: bridgeMeta.returnUrl,
          mode: bridgeMeta.mode,
          accessToken: tokens.access_token,
          expiresIn: tokens.expires_in,
          tokenType: tokens.token_type,
          refreshToken: tokens.refresh_token,
        });
      }

      // On login, pre-warm the user's pinned ref so it is ready to serve
      // immediately after redirect.  setRef() no longer mutates global state;
      // the per-user cookie drives which ref is actually served.
      const pinnedRef = req.signedCookies?.waymark_pinned_ref;
      if (pinnedRef && pinnedRef !== 'main') {
        try {
          const githubSource = req.app.get('githubSource');
          if (githubSource && githubSource.setRef) {
            await githubSource.setRef(pinnedRef);
            console.info(`[auth] Pre-warmed pinned ref on login: ${pinnedRef}`);
          }
        } catch (err) {
          console.warn(`[auth] Failed to pre-warm pinned ref "${pinnedRef}":`, err.message);
        }
      }

      if (returnTo) {
        const dest = returnTo.startsWith(bridgePrefix)
          ? returnTo
          : (returnTo.includes('#') ? returnTo : returnTo + '#waymark_auth_success');
        return res.redirect(dest);
      }

      // Redirect to app — frontend calls /auth/refresh to get the access token
      res.redirect(bp + '/#auth_success');
    } catch (err) {
      console.error('OAuth callback exception:', err);
      if (isAndroidFlow) {
        return res.redirect(androidApp === 'blink' ? 'blinktheend://auth_error' : 'com.waymark.app://auth_error');
      }
      if (returnTo && !returnTo.startsWith(bridgePrefix)) {
        return res.redirect(returnTo + '#waymark_auth_error');
      }
      res.redirect(bp + '/#auth_error');
    }
  });

  /* --- GET /auth/bridge ---
   * Cross-origin popup bridge for trusted companion apps (e.g. Blink the End
   * on pocket-cloud.local or localhost). Sends a short-lived Google access
   * token to window.opener via postMessage scoped strictly to targetOrigin. */
  app.get('/auth/bridge', async (req, res) => {
    const targetOrigin = isAllowedBridgeOrigin(req.query.origin);
    if (!targetOrigin) {
      return res.status(403).type('text/plain').send('Origin not allowed for Waymark auth bridge.');
    }
    res.setHeader('Cache-Control', 'no-store');
    const mode = req.query.mode === 'redirect' ? 'redirect' : 'popup';
    const returnUrl = sanitizeBridgeReturnUrl(req.query.returnUrl, targetOrigin);
    const tried = req.query.tried === '1';
    const reauth = req.query.reauth === '1';
    const loginBack = () => {
      const q = new URLSearchParams({ origin: targetOrigin, tried: '1' });
      if (returnUrl) q.set('returnUrl', returnUrl);
      if (mode === 'redirect') q.set('mode', 'redirect');
      const bridgeReturn = `${bp}/auth/bridge?${q.toString()}`;
      return res.redirect(`${bp}/auth/login?returnTo=${encodeURIComponent(bridgeReturn)}`);
    };
    const deliverError = (msg) => {
      if (mode === 'redirect' && returnUrl) {
        return res.redirect(`${returnUrl}#waymark_auth_error`);
      }
      return sendBridgeHtml(res, targetOrigin, { type: 'waymark_auth_error', error: msg }, returnUrl);
    };

    if (config.WAYMARK_LOCAL) {
      if (!req.cookies.waymark_refresh && !tried) {
        return loginBack();
      }
      if (!req.cookies.waymark_refresh) {
        return deliverError('Sign-in cancelled or cookies blocked');
      }
      return deliverBridgeSuccess(res, {
        targetOrigin,
        returnUrl,
        mode,
        accessToken: 'mock-access-token-' + Date.now(),
        expiresIn: 3600,
        tokenType: 'Bearer',
        refreshToken: req.cookies.waymark_refresh,
      });
    }

    const refreshToken = req.cookies.waymark_refresh;
    if ((!refreshToken || reauth) && !tried) {
      return loginBack();
    }
    if (!refreshToken) {
      return deliverError('Sign-in cancelled or cookies blocked');
    }

    try {
      const tokens = await refreshAccessToken(refreshToken);
      if (tokens.error) {
        res.clearCookie('waymark_refresh', { path: bp + '/auth' });
        if (!tried) return loginBack();
        return deliverError(tokens.error_description || tokens.error);
      }
      if (tokens.refresh_token) {
        res.cookie('waymark_refresh', tokens.refresh_token, REFRESH_COOKIE_OPTS);
      }
      return deliverBridgeSuccess(res, {
        targetOrigin,
        returnUrl,
        mode,
        accessToken: tokens.access_token,
        expiresIn: tokens.expires_in,
        tokenType: tokens.token_type,
        refreshToken: tokens.refresh_token || refreshToken,
      });
    } catch (err) {
      console.error('Auth bridge exception:', err);
      return deliverError('Token refresh failed');
    }
  });

  /* --- GET /auth/exchange ---
   * Called by the Android WebView after onNewIntent catches the
   * com.waymark.app://auth_success?nonce=X deep-link.  Retrieves the
   * refresh token stored by /auth/callback and sets the httpOnly cookie
   * in the WebView's own cookie session. */
  app.get('/auth/exchange', (req, res) => {
    if (config.WAYMARK_LOCAL) {
      // Local mode: just set the mock cookie and redirect
      res.cookie('waymark_refresh', 'mock-refresh-token', REFRESH_COOKIE_OPTS);
      return res.redirect(bp + '/#auth_success');
    }

    const { nonce } = req.query;
    if (!nonce || typeof nonce !== 'string') {
      return res.status(400).send('Missing nonce.');
    }

    const refreshToken = consumeAndroidNonce(nonce);
    if (!refreshToken) {
      // Nonce invalid or expired — send user back to login
      return res.redirect(bp + '/#auth_error');
    }

    res.cookie('waymark_refresh', refreshToken, REFRESH_COOKIE_OPTS);
    res.redirect(bp + '/#auth_success');
  });

  /* --- POST /auth/refresh --- */
  app.post('/auth/refresh', async (req, res) => {
    if (config.WAYMARK_LOCAL) {
      const refreshToken = req.cookies.waymark_refresh;
      if (!refreshToken) {
        return res.status(401).json({ error: 'No refresh token' });
      }
      return res.json({
        access_token: 'mock-access-token-' + Date.now(),
        expires_in: 3600,
        token_type: 'Bearer',
      });
    }

    const refreshToken = req.cookies.waymark_refresh;
    if (!refreshToken) {
      return res.status(401).json({ error: 'No refresh token' });
    }

    try {
      const tokens = await refreshAccessToken(refreshToken);

      if (tokens.error) {
        // Refresh token is expired or revoked — clear cookie
        res.clearCookie('waymark_refresh', { path: bp + '/auth' });
        return res.status(401).json({ error: tokens.error_description || tokens.error });
      }

      // If Google issued a new refresh token (rotation), update the cookie
      if (tokens.refresh_token) {
        res.cookie('waymark_refresh', tokens.refresh_token, REFRESH_COOKIE_OPTS);
      }

      res.json({
        access_token: tokens.access_token,
        expires_in: tokens.expires_in,
        token_type: tokens.token_type,
      });
    } catch (err) {
      console.error('Token refresh exception:', err);
      res.status(500).json({ error: 'Token refresh failed' });
    }
  });

  /* --- POST /auth/agent-bundle ---
     Returns a DURABLE OAuth credential bundle for connecting the signed-in
     user's own Google account to a Waymark AI agent. Unlike the in-memory
     access token, this includes the user's refresh_token so the agent host can
     act on the user's behalf durably (and create Waymarks in THEIR Drive).
     The client_secret is never returned — the agent host refreshes using its
     own copy of the shared app credentials. Delivered only to the already
     authenticated user (has the httpOnly refresh cookie) and intended to be
     pushed to the chosen agent over the end-to-end-encrypted P2P tunnel. */
  app.post('/auth/agent-bundle', async (req, res) => {
    const refreshToken = req.cookies.waymark_refresh;
    if (!refreshToken) {
      return res.status(401).json({ error: 'Not signed in' });
    }

    if (config.WAYMARK_LOCAL) {
      return res.json({
        access_token: 'mock-access-token-' + Date.now(),
        refresh_token: refreshToken,
        client_id: config.GOOGLE_CLIENT_ID || 'mock-client-id',
        token_type: 'Bearer',
        expiry_date: Date.now() + 3600 * 1000,
        scope: (config.SCOPES || []).join(' '),
      });
    }

    try {
      const tokens = await refreshAccessToken(refreshToken);
      if (tokens.error) {
        res.clearCookie('waymark_refresh', { path: bp + '/auth' });
        return res.status(401).json({ error: tokens.error_description || tokens.error });
      }
      // Google may rotate the refresh token — keep the cookie current and hand
      // the freshest refresh token to the agent.
      const effectiveRefresh = tokens.refresh_token || refreshToken;
      if (tokens.refresh_token) {
        res.cookie('waymark_refresh', tokens.refresh_token, REFRESH_COOKIE_OPTS);
      }
      res.json({
        access_token: tokens.access_token,
        refresh_token: effectiveRefresh,
        client_id: config.GOOGLE_CLIENT_ID,
        token_type: tokens.token_type || 'Bearer',
        expiry_date: Date.now() + ((Number(tokens.expires_in) || 3600) * 1000),
        scope: tokens.scope || (config.SCOPES || []).join(' '),
      });
    } catch (err) {
      console.error('Agent bundle exception:', err);
      res.status(500).json({ error: 'Could not build agent credential bundle' });
    }
  });

  /* --- OPTIONS/POST /auth/mobile-refresh ---
   * Stateless refresh endpoint for native companion apps (Blink the End). */
  app.options('/auth/mobile-refresh', (req, res) => {
    applyMobileCors(req, res);
    res.sendStatus(204);
  });

  app.post('/auth/mobile-refresh', express.json({ limit: '16kb' }), async (req, res) => {
    applyMobileCors(req, res);
    const blob = req.body && typeof req.body.blob === 'string' ? req.body.blob : '';
    const refreshToken = unsealMobileRefresh(blob);
    if (!refreshToken) {
      return res.status(401).json({ error: 'Invalid mobile session' });
    }

    if (config.WAYMARK_LOCAL) {
      return res.json({
        access_token: 'mock-access-token-' + Date.now(),
        expires_in: 3600,
        token_type: 'Bearer',
        blob,
      });
    }

    try {
      const tokens = await refreshAccessToken(refreshToken);
      if (tokens.error) {
        return res.status(401).json({ error: tokens.error_description || tokens.error });
      }
      const nextBlob = tokens.refresh_token ? sealMobileRefresh(tokens.refresh_token) : blob;
      return res.json({
        access_token: tokens.access_token,
        expires_in: tokens.expires_in || 3600,
        token_type: tokens.token_type || 'Bearer',
        blob: nextBlob,
      });
    } catch (err) {
      console.error('Mobile refresh exception:', err);
      return res.status(500).json({ error: 'Mobile token refresh failed' });
    }
  });

  /* --- POST /auth/logout --- */
  app.post('/auth/logout', async (req, res) => {
    res.clearCookie('waymark_refresh', { path: bp + '/auth' });
    // Clear the temporary session ref so the user's next visit uses their
    // pinned ref (or the server default) rather than a stale switch.
    res.clearCookie('waymark_session_ref', { path: bp + '/' });

    // Pre-warm the pinned ref so it is ready to serve after login.
    // This is best-effort; per-user cookies drive actual ref resolution.
    const pinnedRef = req.signedCookies?.waymark_pinned_ref || 'main';
    try {
      const githubSource = req.app.get('githubSource');
      if (githubSource && githubSource.setRef) {
        await githubSource.setRef(pinnedRef);
        console.info(`[auth] Pre-warmed pinned ref on logout: ${pinnedRef}`);
      }
    } catch (err) {
      console.warn(`[auth] Failed to pre-warm pinned ref on logout:`, err.message);
    }

    res.json({ success: true });
  });
}

setupAuth.sanitizeReturnTo = sanitizeReturnTo;
setupAuth.sanitizeBridgeReturnUrl = sanitizeBridgeReturnUrl;
setupAuth.isAllowedBridgeOrigin = isAllowedBridgeOrigin;
setupAuth.sealMobileRefresh = sealMobileRefresh;
setupAuth.unsealMobileRefresh = unsealMobileRefresh;
setupAuth.REFRESH_COOKIE_OPTS = REFRESH_COOKIE_OPTS;
module.exports = setupAuth;
