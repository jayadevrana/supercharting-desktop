'use strict';
const assert = require('assert');
const { isInApp, isSignIn, isSafeExternal, handbackCode, googleStartUrl } = require('../src/policy');
const yes = ['https://supercharting.com/', 'https://supercharting.com/desk', 'https://www.supercharting.com/x', 'https://payments.cashfree.com/order', 'https://sdk.cashfree.com/js/v3/cashfree.js'];
const no = ['http://supercharting.com/', 'https://supercharting.com.evil.com/', 'https://evilsupercharting.com/', 'https://supercharting.com:8443/', 'https://a:b@supercharting.com/',
  'https://accounts.google.com/o/oauth2', 'https://google.com/', 'file:///C:/Windows', 'javascript:alert(1)', 'https://cashfree.com.evil.io/'];
yes.forEach((u) => assert.ok(isInApp(u), 'in app: ' + u));
no.forEach((u) => assert.ok(!isInApp(u), 'blocked: ' + u));
assert.ok(isSignIn('https://supercharting.com/auth/google'));
assert.ok(isSignIn('https://supercharting.com/auth/google/callback?x=1'));
assert.ok(!isSignIn('https://supercharting.com/auth'));
['https://x.com/a', 'http://example.org', 'mailto:a@b.c'].forEach((u) => assert.ok(isSafeExternal(u), 'external ok: ' + u));
['file:///C:/Windows/System32/calc.exe', 'smb://host/share', 'ms-settings:', 'javascript:1', 'https://u:p@x.com', 'vbscript:x', 'x'.repeat(5000)].forEach((u) => assert.ok(!isSafeExternal(u), 'external refused: ' + u));
const C = 'A'.repeat(21) + '_-' + 'b'.repeat(20);
assert.strictEqual(handbackCode('supercharting://auth?code=' + C), C);
assert.strictEqual(handbackCode('supercharting://auth/?code=' + C), C);
['supercharting://auth?code=short', 'supercharting://evil?code=' + C, 'supercharting://auth/x?code=' + C,
  'supercharting://auth?code=' + C + '&next=https://evil.com', 'https://supercharting.com/auth?code=' + C,
  'supercharting://u:p@auth?code=' + C, 'supercharting://auth?code=' + C.slice(1) + '%2F', 'not a url'].forEach((u) => assert.strictEqual(handbackCode(u), null, 'handback refused: ' + u));
assert.strictEqual(googleStartUrl('https://supercharting.com/auth/google?next=/chart', 'CH'), 'https://supercharting.com/auth/google?desktop=CH&next=%2Fchart');
assert.strictEqual(googleStartUrl('https://supercharting.com/auth/google?next=//evil.com', 'CH'), 'https://supercharting.com/auth/google?desktop=CH');
console.log('policy tests passed:', yes.length + no.length + 10);
