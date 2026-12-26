// Runs in the test window beside Skillsinator, in the same process, for two things:
// - The network: fetch() is answered from here, and any other connection that leaves this computer is refused and
//   written down, which fails the test.
// - window.js can ask VS Code itself, for what a page can't tell, such as the problems in a file.
const vscode = require('vscode');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

const dir = process.env.SKILLSINATOR_TEST;
const note = (file, line) => fs.appendFileSync(path.join(dir, file), JSON.stringify(line) + '\n');

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const [to] = Array.isArray(args[0]) ? args[0] : args;
  const host = to && typeof to === 'object' ? to.host : typeof args[1] === 'string' ? args[1] : undefined;
  if (host && !/^(localhost|127\.0\.0\.1|::1)$/.test(host)) {
    note('forbidden.log', 'a connection to ' + host);
    process.nextTick(() => this.destroy(new Error('no network in this test')));
    return this;
  }
  return connect.apply(this, args);
};

const answer = data => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) });
globalThis.fetch = async url => {
  const { host, pathname, searchParams } = new URL(String(url));
  note('fetch.log', String(url));
  if (host === 'skills.sh' && pathname === '/api/search') {
    const all = JSON.parse(fs.readFileSync(path.join(dir, 'search.json'), 'utf8'));
    return answer({ skills: all.filter(s => s.skillId.includes(searchParams.get('q'))) });
  }
  if (host === 'skills.sh' && pathname.startsWith('/api/v1/skills/audit/')) {
    // As slow as a real one, or as the test wants it.
    while (fs.existsSync(path.join(dir, 'hold-audit'))) await new Promise(done => setTimeout(done, 50));
    return answer({ audits: [{ provider: 'Example Audits', status: 'pass', riskLevel: 'LOW', summary: 'Made up for this test.' }] });
  }
  note('forbidden.log', 'fetch ' + url);
  throw new Error('no network in this test');
};

// For stand-in.js: a call from this process may be Skillsinator's.
fs.writeFileSync(path.join(dir, 'host'), String(process.pid));

exports.activate = () => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => { body += d; }).on('end', async () => {
      try {
        const { code, args } = JSON.parse(body);
        const value = await new Function('vscode', 'args', `return (${code})(vscode, ...args)`)(vscode, args);
        res.end(JSON.stringify({ value }));
      } catch (e) {
        res.end(JSON.stringify({ error: e.stack }));
      }
    });
  }).listen(0, '127.0.0.1', () => {
    fs.writeFileSync(path.join(dir, 'port.tmp'), String(server.address().port));
    fs.renameSync(path.join(dir, 'port.tmp'), path.join(dir, 'port'));
  });
};
