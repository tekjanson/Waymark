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
