const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../script.js'), 'utf8');
const start = source.indexOf('// --- Referral Count ---');
const end = source.indexOf('// --- Mobile Nav Toggle ---');
assert.ok(start >= 0 && end > start, 'The production referral block must exist');
const block = source.slice(start, source.lastIndexOf('(function () {', end));

function open(href) {
  const frames = [];
  const addresses = [];
  vm.runInNewContext(block, {
    URL,
    window: {
      location: { href },
      history: { state: null, replaceState: (state, title, url) => addresses.push(url) },
    },
    document: { createElement: () => ({ setAttribute() {} }), body: { appendChild: frame => frames.push(frame) } },
  });
  return { frames: frames.map(frame => [frame.src, frame.hidden]), addresses };
}

test('a tagged link is counted once and the tag is removed', () => {
  assert.deepEqual(open('https://cortrix.ai/blog/post/?ref=x'), {
    frames: [['/ref/x/blog/post/', true]], addresses: ['/blog/post/'],
  });
});
test('the home page works without a page path', () => {
  assert.deepEqual(open('https://cortrix.ai/?ref=x-scott'), { frames: [['/ref/x-scott/', true]], addresses: ['/'] });
});
test('other parameters and the anchor are kept', () => {
  assert.deepEqual(open('https://cortrix.ai/blog/post/?a=1&ref=juejin#install').addresses, ['/blog/post/?a=1#install']);
});
test('a page without a tag is left alone', () => {
  assert.deepEqual(open('https://cortrix.ai/blog/post/?a=1'), { frames: [], addresses: [] });
});
test('unsafe or oversized tags are removed but not counted', () => {
  for (const tag of ['', 'X', '../r', '%2F%2Fevil.example', '%3Cscript%3E', 'a'.repeat(21)]) {
    assert.deepEqual(open(`https://cortrix.ai/blog/post/?ref=${tag}`), { frames: [], addresses: ['/blog/post/'] }, tag);
  }
});
