'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const cookieParser = require('cookie-parser');

process.env.WAYMARK_LOCAL = 'true';
process.env.BASE_PATH = '/waymark';
process.env.NODE_ENV = 'test';

const setupAuth = require('../server/auth');

function startTestApp() {
  const app = express();
  app.use(cookieParser());
  const router = express.Router();
  setupAuth(router);
  app.use('/waymark', router);
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, base: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('sanitizeReturnTo allows safe relative paths and rejects open redirects', () => {
  assert.equal(setupAuth.sanitizeReturnTo('/blink-the-end/'), '/blink-the-end/');
  assert.equal(
    setupAuth.sanitizeReturnTo('/waymark/auth/bridge?origin=https%3A%2F%2Fpocket-cloud.local%3A8443&tried=1'),
    '/waymark/auth/bridge?origin=https%3A%2F%2Fpocket-cloud.local%3A8443&tried=1'
  );
  assert.equal(setupAuth.sanitizeReturnTo('//evil.example/steal'), null);
  assert.equal(setupAuth.sanitizeReturnTo('https://evil.example/'), null);
  assert.equal(setupAuth.sanitizeReturnTo('javascript:alert(1)'), null);
  assert.equal(setupAuth.sanitizeReturnTo('/foo/../bar'), null);
  assert.equal(setupAuth.sanitizeReturnTo('/foo\\bar'), null);
  assert.equal(setupAuth.sanitizeReturnTo(''), null);
});

test('isAllowedBridgeOrigin strictly allowlists trusted origins and loopback', () => {
  assert.equal(setupAuth.isAllowedBridgeOrigin('https://swiftirons.com'), 'https://swiftirons.com');
  assert.equal(setupAuth.isAllowedBridgeOrigin('https://tekjanson.github.io'), 'https://tekjanson.github.io');
  assert.equal(setupAuth.isAllowedBridgeOrigin('https://pocket-cloud.local:8443'), 'https://pocket-cloud.local:8443');
  assert.equal(setupAuth.isAllowedBridgeOrigin('http://pocket-cloud.local:8080'), 'http://pocket-cloud.local:8080');
  assert.equal(setupAuth.isAllowedBridgeOrigin('http://localhost:5400'), 'http://localhost:5400');
  assert.equal(setupAuth.isAllowedBridgeOrigin('http://127.0.0.1:8080'), 'http://127.0.0.1:8080');
  assert.equal(setupAuth.isAllowedBridgeOrigin('https://evil.example'), null);
  assert.equal(setupAuth.isAllowedBridgeOrigin('javascript:alert(1)'), null);
  assert.equal(setupAuth.isAllowedBridgeOrigin(''), null);
});

test('GET /waymark/auth/bridge rejects untrusted origins with 403', async () => {
  const { server, base } = await startTestApp();
  try {
    const res = await fetch(`${base}/waymark/auth/bridge?origin=${encodeURIComponent('https://evil.example')}`);
    assert.equal(res.status, 403);
  } finally {
    server.close();
  }
});

test('GET /waymark/auth/bridge redirects to login without cookie and posts token with cookie', async () => {
  const { server, base } = await startTestApp();
  try {
    const origin = 'https://pocket-cloud.local:8443';
    const r1 = await fetch(`${base}/waymark/auth/bridge?origin=${encodeURIComponent(origin)}`, { redirect: 'manual' });
    assert.equal(r1.status, 302);
    assert.match(r1.headers.get('location') || '', /^\/waymark\/auth\/login\?returnTo=/);

    const rLogin = await fetch(`${base}/waymark/auth/login?returnTo=${encodeURIComponent('/blink-the-end/')}`, { redirect: 'manual' });
    assert.equal(rLogin.status, 302);
    assert.equal(rLogin.headers.get('location'), '/blink-the-end/#waymark_auth_success');
    const cookie = (rLogin.headers.get('set-cookie') || '').split(';')[0];
    assert.match(cookie, /^waymark_refresh=/);

    const r2 = await fetch(`${base}/waymark/auth/bridge?origin=${encodeURIComponent(origin)}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(r2.status, 200);
    const html = await r2.text();
    assert.ok(html.includes('waymark_auth_token'));
    assert.ok(html.includes('https://pocket-cloud.local:8443'));
    assert.equal(r2.headers.get('cache-control'), 'no-store');
  } finally {
    server.close();
  }
});

test('sealMobileRefresh/unsealMobileRefresh round-trips and rejects tampered blobs', () => {
  const sealed = setupAuth.sealMobileRefresh('1//test-refresh-token');
  assert.ok(sealed && typeof sealed === 'string');
  assert.equal(setupAuth.unsealMobileRefresh(sealed), '1//test-refresh-token');
  assert.equal(setupAuth.unsealMobileRefresh(sealed.slice(0, -2) + 'AA'), null);
  assert.equal(setupAuth.unsealMobileRefresh('not-a-valid-blob'), null);
});

test('GET /waymark/auth/login?app=blink redirects to blinktheend:// and mobile-refresh exchanges blob with CORS', async () => {
  const { server, base } = await startTestApp();
  try {
    const rLogin = await fetch(`${base}/waymark/auth/login?app=blink`, { redirect: 'manual' });
    assert.equal(rLogin.status, 302);
    const loc = rLogin.headers.get('location') || '';
    assert.match(loc, /^blinktheend:\/\/auth_success\?blob=/);
    const blob = new URL(loc).searchParams.get('blob');
    assert.ok(blob);

    const rOk = await fetch(`${base}/waymark/auth/mobile-refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://blinktheend.local' },
      body: JSON.stringify({ blob }),
    });
    assert.equal(rOk.status, 200);
    assert.equal(rOk.headers.get('access-control-allow-origin'), 'https://blinktheend.local');
    const okBody = await rOk.json();
    assert.match(okBody.access_token || '', /^mock-access-token-/);
    assert.equal(okBody.blob, blob);

    const rBad = await fetch(`${base}/waymark/auth/mobile-refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ blob: 'tampered' }),
    });
    assert.equal(rBad.status, 401);
    assert.equal(rBad.headers.get('access-control-allow-origin'), null);
  } finally {
    server.close();
  }
});

test('REFRESH_COOKIE_OPTS uses SameSite=Lax even in production and bridge mode=redirect delivers sealed blob with CORS', async () => {
  assert.equal(setupAuth.REFRESH_COOKIE_OPTS.sameSite, 'lax');
  assert.equal(setupAuth.REFRESH_COOKIE_OPTS.httpOnly, true);

  // Verify production mode module load also sets sameSite='lax' & secure=true
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const authPath = require.resolve('../server/auth');
  const cfgPath = require.resolve('../server/config');
  const savedAuth = require.cache[authPath];
  const savedCfg = require.cache[cfgPath];
  delete require.cache[authPath];
  delete require.cache[cfgPath];
  const prodAuth = require('../server/auth');
  assert.equal(prodAuth.REFRESH_COOKIE_OPTS.sameSite, 'lax');
  assert.equal(prodAuth.REFRESH_COOKIE_OPTS.secure, true);
  require.cache[authPath] = savedAuth;
  require.cache[cfgPath] = savedCfg;
  process.env.NODE_ENV = prevEnv;

  const { server, base } = await startTestApp();
  try {
    const origin = 'http://pocket-cloud.local:8080';
    const retUrl = 'http://pocket-cloud.local:8080/blink-breaker/';
    const r1 = await fetch(
      `${base}/waymark/auth/bridge?origin=${encodeURIComponent(origin)}&returnUrl=${encodeURIComponent(retUrl)}&mode=redirect`,
      { redirect: 'manual' }
    );
    assert.equal(r1.status, 302);
    const loc1 = r1.headers.get('location') || '';
    assert.match(loc1, /^\/waymark\/auth\/login\?returnTo=/);
    assert.ok(decodeURIComponent(loc1).includes('mode=redirect'));

    const r2 = await fetch(
      `${base}/waymark/auth/bridge?origin=${encodeURIComponent(origin)}&returnUrl=${encodeURIComponent(retUrl)}&mode=redirect`,
      { redirect: 'manual', headers: { Cookie: 'waymark_refresh=mock-refresh-token' } }
    );
    assert.equal(r2.status, 302);
    const loc2 = r2.headers.get('location') || '';
    assert.ok(loc2.startsWith(`${retUrl}#waymark_blob=`));
    const blob = decodeURIComponent(loc2.split('#waymark_blob=')[1]);

    const rCors = await fetch(`${base}/waymark/auth/mobile-refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ blob }),
    });
    assert.equal(rCors.status, 200);
    assert.equal(rCors.headers.get('access-control-allow-origin'), origin);
  } finally {
    server.close();
  }
});
