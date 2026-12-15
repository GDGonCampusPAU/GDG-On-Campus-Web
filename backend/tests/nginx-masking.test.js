// The access log must hide a jury token and nothing else. CI has no nginx, so the map rules of
// nginx.conf are evaluated here (first matching regex wins, as in nginx).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const conf = fs.readFileSync(path.join(__dirname, '..', '..', 'nginx', 'nginx.conf'), 'utf8').replace(/\r\n/g, '\n');

/** @param {string} name variable the map defines */
const mapOf = name => {
  const block = conf.split('\nmap ').find(part => part.split('\n')[0].includes(`$${name} {`));
  assert.ok(block, `map ${name} not found`);
  const body = block.slice(block.indexOf('{') + 1, block.indexOf('\n}'));
  const rules = [...body.matchAll(/^\s+"~\*(.+?)"\s+"(.*?)";\s*$/gm)].map(([, pattern, output]) => ({ pattern: new RegExp(pattern, 'i'), output }));
  assert.ok(rules.length, `no rules in ${name}`);
  return value => {
    for (const { pattern, output } of rules) {
      const match = pattern.exec(value);
      if (match) return output.replace(/\$([a-z_]+)/g, (_, key) => match.groups?.[key] ?? '');
    }
    return value;
  };
};

const request = mapOf('jury_safe_request');
const referer = mapOf('jury_safe_referer');
const token = () => randomBytes(24).toString('base64url');

const ATTACKS = [
  'GET /juri/../api/v1/auth/login HTTP/1.1',
  'POST /juri/../api/v1/auth/login HTTP/1.1',
  'GET /juri/../../.env HTTP/1.1',
  'GET /juri/%3Cscript%3Ealert(1)%3C/script%3E HTTP/1.1',
  'GET /juri/../uploads/cv.pdf HTTP/1.1',
  'GET /juri/wp-login.php HTTP/1.1',
  'GET /juri/x?cmd=cat%20/etc/passwd HTTP/1.1',
  'POST /api/v1/auth/login?x=juri/ HTTP/1.1',
  'GET /kayit?next=/juri/abcdefghijklmnopqrstuvwxyz012345 HTTP/1.1',
];
for (const line of ATTACKS) {
  test(`attack stays readable: ${line}`, () => assert.equal(request(line), line));
}

test('whatever follows a token-shaped segment stays readable', () => {
  const decoy = 'A'.repeat(32);
  for (const tail of ['/../../api/v1/auth/login', '/../.env', '.php', '%2F..%2Fadmin', '?cmd=id']) {
    const masked = request(`GET /juri/${decoy}${tail} HTTP/1.1`);
    assert.ok(masked.includes(tail), masked);
    assert.ok(!masked.includes(decoy), masked);
  }
});

test('real links are hidden in every form a phone or chat app produces', () => {
  for (let i = 0; i < 2000; i += 1) {
    const secret = token();
    for (const target of [`/juri/${secret}`, `/JURI/${secret}`, `//juri/${secret}`, `/juri//${secret}`, `/juri/%20${secret}`, `/juri/${secret}/`,
      `/juri/${secret}?takim=abc`, `/juri/${secret}.`, `/juri/${secret})`, `/juri/${secret.slice(0, 31)}`, `/juri/${secret}${secret}`]) {
      const masked = request(`GET ${target} HTTP/1.1`);
      assert.ok(!masked.includes(secret.slice(0, 24)), `${target} -> ${masked}`);
      assert.ok(masked.includes('[hidden]'));
    }
  }
});

test('a Referer loses the token and nothing else', () => {
  const secret = token();
  assert.equal(referer(`https://gdgocpamukkale.com/juri/${secret}?takim=1`), 'https://gdgocpamukkale.com/juri/[hidden]?takim=1');
  for (const value of ['https://example.com/juri/../api/v1/auth/login', 'https://example.com/?x=/juri/1']) assert.equal(referer(value), value);
});

test('the hackathon moved under /hackathon: its jury links are masked like the old ones', () => {
  for (let i = 0; i < 500; i += 1) {
    const secret = token();
    for (const target of [`/hackathon/juri/${secret}`, `//hackathon//juri/${secret}`, `/hackathon/juri/%20${secret}`, `/hackathon/juri/${secret}?takim=abc`]) {
      const masked = request(`GET ${target} HTTP/1.1`);
      assert.ok(!masked.includes(secret.slice(0, 24)), `${target} -> ${masked}`);
      assert.ok(masked.includes('[hidden]'));
    }
    assert.equal(referer(`https://gdgocpamukkale.com/hackathon/juri/${secret}?takim=1`), 'https://gdgocpamukkale.com/hackathon/juri/[hidden]?takim=1');
  }
  for (const line of ['GET /hackathon/juri/../api/v1/auth/login HTTP/1.1', 'GET /hackathon/program?next=/hackathon/juri/abcdefghijklmnopqrstuvwxyz012345 HTTP/1.1']) {
    assert.equal(request(line), line);
  }
  assert.equal(referer('https://example.com/hackathon/juri/../api/v1/auth/login'), 'https://example.com/hackathon/juri/../api/v1/auth/login');
});

test('jury links under /juri/ and /hackathon/juri/ get no-referrer and noindex', () => {
  const policy = mapOf('site_referrer_policy');
  const robots = mapOf('site_robots_tag');
  for (const uri of ['/juri/abc', '/hackathon/juri/abc', '//hackathon//juri/abc']) {
    assert.equal(policy(uri), 'no-referrer', uri);
    assert.equal(robots(uri), 'noindex, nofollow', uri);
  }
  assert.notEqual(policy('/hackathon/program'), 'no-referrer');
});

/** Body of `location <header> {...}` in the main (first) server block, nested braces included. */
const locationBody = header => {
  const start = conf.indexOf(`\n    location ${header} {`);
  assert.ok(start >= 0, `location ${header} not found`);
  const open = conf.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < conf.length; i += 1) {
    if (conf[i] === '{') depth += 1;
    else if (conf[i] === '}' && (depth -= 1) === 0) return conf.slice(open + 1, i);
  }
  throw new Error(`location ${header} is not closed`);
};
const mainServer = conf.slice(conf.indexOf('\nserver {'), conf.indexOf('\n# 2. Core Team'));

test('old hackathon paths 301 to /hackathon and keep the query string', () => {
  for (const old of ['/kayit', '/basvurum', '/program', '/ekip', '/admin', '/admin/juri']) {
    assert.ok(locationBody(`= ${old}`).includes(`return 301 /hackathon${old}$is_args$args;`), old);
  }
  assert.ok(locationBody('= /hackathon').includes('return 301 /hackathon/$is_args$args;'));
  // $request_uri carries the token and the query string unchanged.
  assert.ok(locationBody('^~ /juri/').includes('return 301 /hackathon$request_uri;'));
  // A relative Location: behind TLS-terminating NPM an absolute one would downgrade to http://.
  assert.match(mainServer, /^\s+absolute_redirect off;/m);
});

test('/ serves the site, /hackathon/ the hackathon, and only / sends a CSP', () => {
  assert.match(mainServer, /^\s+root \/usr\/share\/nginx\/html\/site;/m);
  assert.match(locationBody('^~ /hackathon/'), /try_files \$uri \$uri\/ \/hackathon\/index\.html;/);
  const home = locationBody('/');
  assert.match(home, /try_files \$uri \$uri\/ \/index\.html;/);
  const csp = `add_header Content-Security-Policy "default-src 'self'; img-src 'self' https://res.cloudinary.com data:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'" always;`;
  assert.ok(home.includes(csp));
  assert.equal(conf.split('Content-Security-Policy').length - 1, 1, 'CSP must appear once, in location /');
  // add_header in a location drops the server-level ones, so / repeats them.
  for (const header of ['X-Content-Type-Options "nosniff"', 'X-Frame-Options "SAMEORIGIN"', 'Referrer-Policy $site_referrer_policy', 'X-Robots-Tag $site_robots_tag']) {
    assert.ok(home.includes(`add_header ${header} always;`), header);
  }
});

test('maintenance page and og-image live under /hackathon/', () => {
  assert.match(locationBody('@maintenance'), /rewrite \^ \/hackathon\/maintenance\.html break;/);
  // Maintenance takes down only the hackathon; the homepage keeps serving.
  assert.match(locationBody('^~ /hackathon/'), /if \(-f \/etc\/nginx\/maintenance\/active\.json\) \{\s+return 503;/);
  assert.ok(!locationBody('/').includes('maintenance'), 'location / must not check the maintenance flag');
  assert.match(locationBody('= /hackathon/og-image.png'), /expires 1h;/);
  assert.ok(!conf.includes('location = /og-image.png'));
  // The hashed assets under /hackathon/ keep the long cache (^~ skips the top-level static rule).
  assert.match(locationBody('^~ /hackathon/'), /Cache-Control "public, immutable"/);
});
