const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHostedImagesOrigin, ORIGIN_SIGNED_URL_SECONDS} = require('../dist/hosted-images');

const ID = 'd90e7b6f-63c5-4588-b40e-1cbc9ec9cb00';
const SIGNED = 'https://imagedelivery.net/test-account-hash/' + ID +
  '/kgstory960?exp=1797847500&sig=' + 'a'.repeat(64);

function binding(sign) {
  return {hosted: {image(id) { return {signedUrl: options => sign(id, options)}; }}};
}

test('Hosted Images binding absent or incomplete fails closed', () => {
  for (const value of [undefined, null, {}, {hosted: {}}, {hosted: {image: 1}}]) {
    assert.equal(createHostedImagesOrigin(value), null);
  }
});

test('Hosted Images signing selects exact image and variant with finite expiry', async () => {
  const calls = [];
  const origin = createHostedImagesOrigin(binding(async (id, opts) => {
    calls.push({id, opts});
    return SIGNED;
  }));
  assert.equal(await origin.signedUrl(ID, 'kgstory960', new AbortController().signal), SIGNED);
  assert.deepEqual(calls, [{id: ID, opts: {variant: 'kgstory960', expiresIn: 120}}]);
  assert.equal(ORIGIN_SIGNED_URL_SECONDS, 120);
});

test('invalid images and unsupported variants cannot invoke the binding', async () => {
  let calls = 0;
  const origin = createHostedImagesOrigin(binding(async () => { calls++; return SIGNED; }));
  for (const [id, variant] of [
    ['bad.id', 'kgstory960'], [ID, 'public'], [ID, 'legacy'], [ID, 'default'],
    [ID, 'kgstory999'], ['a'.repeat(129), 'kgstory960'],
  ]) {
    await assert.rejects(origin.signedUrl(id, variant, new AbortController().signal));
  }
  assert.equal(calls, 0);
});

test('signal aborted before signing prevents any binding call', async () => {
  let calls = 0;
  const origin = createHostedImagesOrigin(binding(async () => { calls++; return SIGNED; }));
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(origin.signedUrl(ID, 'kgstory960', controller.signal));
  assert.equal(calls, 0);
});

test('signal aborted while signing prevents releasing the origin URL', async () => {
  const controller = new AbortController();
  const origin = createHostedImagesOrigin(binding(async () => {
    controller.abort();
    return SIGNED;
  }));
  await assert.rejects(origin.signedUrl(ID, 'kgstory960', controller.signal));
});

test('binding failures are not bypassed by unsigned or direct URL fallbacks', async () => {
  const origin = createHostedImagesOrigin(binding(async () => {
    throw new Error('test upstream failure');
  }));
  await assert.rejects(origin.signedUrl(ID, 'kgstory960', new AbortController().signal));
});

test('malformed Cloudflare binding return values are rejected', async () => {
  for (const value of [null, undefined, {url: SIGNED}, 0]) {
    const origin = createHostedImagesOrigin(binding(async () => value));
    await assert.rejects(origin.signedUrl(ID, 'kgstory960', new AbortController().signal));
  }
});

test('individual image handle must expose signedUrl', async () => {
  const origin = createHostedImagesOrigin({hosted: {image: () => ({})}});
  await assert.rejects(origin.signedUrl(ID, 'kgstory960', new AbortController().signal));
});

test('all three private named variants pass through unchanged', async () => {
  const observed = [];
  const origin = createHostedImagesOrigin(binding(async (_id, options) => {
    observed.push(options.variant);
    return SIGNED;
  }));
  for (const variant of ['kgstory960', 'kgstory1280', 'kgstory1920']) {
    await origin.signedUrl(ID, variant, new AbortController().signal);
  }
  assert.deepEqual(observed, ['kgstory960', 'kgstory1280', 'kgstory1920']);
});
