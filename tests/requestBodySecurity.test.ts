import {expect, test} from '@jest/globals';
import {spawnSync} from 'child_process';

test('parses ordinary bodies and survives trailing data after a compressed body', () => {
  // An unhandled decoder error used to kill Node; isolate that failure from Jest.
  const script = String.raw`
    const assert = require('node:assert/strict');
    const http = require('node:http');
    const zlib = require('node:zlib');
    const {once} = require('node:events');
    const express = require(process.argv[1]);
    const app = express();
    let trailingRequest;
    const trailing = Buffer.alloc(1024, 0xff);
    app.use(express.json());
    app.use(express.urlencoded({extended: true}));
    app.post('/echo', (req, res) => res.json(req.body));
    app.post('/trailing', (req, res) => {
      assert.deepEqual(req.body, {ok: true});
      res.json(req.body);
      // The second write reaches the decoder only after parsing has finished.
      setImmediate(() => trailingRequest.end(trailing));
    });
    app.get('/health', (_req, res) => res.sendStatus(204));
    app.use((err, _req, res, _next) => res.status(err.status || 500).json({error: true}));
    const server = http.createServer(app);
    (async () => {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const port = server.address().port;
      const base = 'http://127.0.0.1:' + port;
      for (const compressed of [false, true]) {
        const text = JSON.stringify({title: 'fixture', page: 12});
        const response = await fetch(base + '/echo', {method: 'POST',
          headers: {'Content-Type': 'application/json', ...(compressed ? {'Content-Encoding': 'gzip'} : {})},
          body: compressed ? zlib.gzipSync(text) : text, signal: AbortSignal.timeout(2000)});
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), {title: 'fixture', page: 12});
      }
      const form = await fetch(base + '/echo', {method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: 'filter[author]=fixture&tags[]=one&tags[]=two', signal: AbortSignal.timeout(2000)});
      assert.equal(form.status, 200);
      assert.deepEqual(await form.json(), {filter: {author: 'fixture'}, tags: ['one', 'two']});
      const malformed = await fetch(base + '/echo', {method: 'POST',
        headers: {'Content-Type': 'application/json', 'Content-Encoding': 'gzip'},
        body: 'invalid compressed data', signal: AbortSignal.timeout(2000)});
      assert.equal(malformed.status, 400);
      await malformed.arrayBuffer();
      const paddedGzip = Buffer.concat([zlib.gzipSync('{"ok":true}'), Buffer.from([0]), Buffer.alloc(128 * 1024, 0x58)]);
      await new Promise((resolve, reject) => {
        const req = http.request({hostname: '127.0.0.1', port, path: '/echo', method: 'POST', agent: false,
          headers: {'Content-Type': 'application/json', 'Content-Encoding': 'gzip',
            'Content-Length': paddedGzip.length}}, response => {
          assert.equal(response.statusCode, 200);
          response.resume(); response.on('end', resolve); response.on('error', reject);
        });
        req.on('error', reject);
        req.setTimeout(2000, () => req.destroy(new Error('Padded gzip fixture timed out')));
        req.end(paddedGzip);
      });
      await new Promise(resolve => setTimeout(resolve, 200));
      const first = Buffer.concat([zlib.deflateSync('{"ok":true}'), Buffer.from([0])]);
      await new Promise((resolve, reject) => {
        trailingRequest = http.request({hostname: '127.0.0.1', port, path: '/trailing', method: 'POST', agent: false,
          headers: {'Content-Type': 'application/json', 'Content-Encoding': 'deflate',
            'Content-Length': first.length + trailing.length}}, response => {
          assert.equal(response.statusCode, 200);
          response.resume(); response.on('end', resolve); response.on('error', reject);
        });
        trailingRequest.on('error', reject);
        trailingRequest.setTimeout(2000, () => trailingRequest.destroy(new Error('Fixture timed out')));
        trailingRequest.write(first);
      });
      await new Promise(resolve => setTimeout(resolve, 100));
      const health = await fetch(base + '/health', {signal: AbortSignal.timeout(2000)});
      assert.equal(health.status, 204);
      console.log('BODY_SECURITY_OK');
    })().catch(error => {console.error(error); process.exitCode = 1;}).finally(() => {
      trailingRequest?.destroy(); server.closeAllConnections(); server.close();
    });
  `;
  const result = spawnSync(process.execPath, ['-e', script, require.resolve('express')], {
    encoding: 'utf8', timeout: 8000, maxBuffer: 1024 * 1024
  });
  expect({error: result.error?.message, signal: result.signal, status: result.status, stderr: result.stderr})
    .toEqual({error: undefined, signal: null, status: 0, stderr: ''});
  expect(result.stdout).toContain('BODY_SECURITY_OK');
}, 10000);
