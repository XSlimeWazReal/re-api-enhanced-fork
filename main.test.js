const assert = require('assert')
const main = require('./main')

describe('methods in server.js', () => {
  it('has serveNcmApi', () => {
    assert.strictEqual(typeof main.serveNcmApi, 'function')
  })

  it('has getModulesDefinitions', () => {
    assert.strictEqual(typeof main.getModulesDefinitions, 'function')
  })
})

describe('methods in module', () => {
  it('has activate_init_profile', () => {
    assert.strictEqual(typeof main.activate_init_profile, 'function')
  })
})

const anticheat = require('./util/anticheat')
const webr1 = require('./util/anticheat/webr1')

const TEST_UUID = Buffer.from([0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77])

describe('anticheat token vectors', () => {
  it('builds the web r=1 token from a fixed timestamp/uuid', () => {
    assert.strictEqual(
      anticheat.web.buildWebTokenWith(
        'kWDtXK/cZYhAAEQFVQPZSS0kb8ABWtWq',
        1700000000000,
        TEST_UUID,
      ),
      '9ca17ae2e6ffcda170e2e6ee8cd650b88885d0e2529bb88fa2c85b868a9fb1d95991f0a583bb4b8289bcb8f42af0feaec3b92a9cb0bc8dd17eb1888784ea4b839f8ba3c14ba39aa6d8c23eb78c83d9ef4a978aee9e',
    )
  })

  it('builds the android nonce and signature', () => {
    const { androidNonce, androidSign } = require('./util/anticheat/common')
    const nonce = androidNonce(1700000000000, TEST_UUID)
    assert.strictEqual(nonce, 'VRQxH9y/56EAAAEBBAaFj7C6uTM8lBUV')
    assert.strictEqual(
      androidSign('dt-value', nonce, 5),
      '9hHNJL/ZyT1tLdagvxXYMw==',
    )
  })

  it('builds the android r=5 token from a fixed timestamp/uuid', () => {
    assert.strictEqual(
      anticheat.android.buildAndroidTokenWith(
        'dt-value',
        1700000000000,
        TEST_UUID,
      ),
      '9ca17ae2e6fbcda170e2e6ee85f727b6bfa496e82af0feaec3b92a968e9f99cb33bbf1fbd7c84b839f8ba3c14ba39aa6d8c23eb78c83d9ef4a978aeecda180e2e6eedaeb448e9684d0d97398efbcade76ba5aab8b9dc47b5e3f3c300',
    )
  })

  it('decrypts both token shapes back to JSON', () => {
    const web = anticheat.web.buildWebTokenWith(
      'did-value',
      1700000000000,
      TEST_UUID,
    )
    const webPlain = JSON.parse(anticheat.web.decryptWebToken(web))
    assert.strictEqual(webPlain.r, 1)
    assert.strictEqual(webPlain.d, 'did-value')
    assert.ok(webPlain.b)
    assert.strictEqual(webPlain.t, undefined)

    const android = anticheat.android.buildAndroidTokenWith(
      'dt-value',
      1700000000000,
      TEST_UUID,
    )
    const androidPlain = JSON.parse(
      anticheat.android.decryptAndroidToken(android),
    )
    assert.strictEqual(androidPlain.r, 5)
    assert.strictEqual(androidPlain.d, 'dt-value')
    assert.ok(androidPlain.b)
    assert.ok(androidPlain.t)
  })

  it('builds the offline android token with empty dt and signature', () => {
    const { androidSign } = require('./util/anticheat/common')
    const token = anticheat.android.buildAndroidTokenWith(
      '',
      1700000000000,
      TEST_UUID,
    )
    const plain = JSON.parse(anticheat.android.decryptAndroidToken(token))
    assert.strictEqual(plain.r, 5)
    assert.strictEqual(plain.d, '')
    assert.ok(plain.b)
    assert.strictEqual(plain.t, androidSign('', plain.b))
  })
})

describe('anticheat mode resolution', () => {
  it('honours endpoint defaults and query overrides', () => {
    assert.strictEqual(anticheat.resolveMode('web', {}), 'web')
    assert.strictEqual(
      anticheat.resolveMode('web', { anticheat: 'none' }),
      'none',
    )
    assert.strictEqual(
      anticheat.resolveMode('web', { anticheat: 'android' }),
      'android',
    )
    assert.strictEqual(
      anticheat.resolveMode('none', {
        anticheat: 'fixed',
        checkToken: 'fixed-token',
      }),
      'fixed',
    )
  })

  it('rejects unknown modes and fixed without a token', () => {
    assert.throws(
      () => anticheat.resolveMode('none', { anticheat: 'v2' }),
      /unknown anticheat mode/,
    )
    assert.throws(
      () => anticheat.resolveMode('fixed', {}),
      /requires checkToken/,
    )
  })

  it('returns a stable 64-hex random placeholder', async () => {
    const first = await anticheat.getToken('random')
    const second = await anticheat.getToken('random')
    assert.strictEqual(first, second)
    assert.match(first, /^[0-9a-f]{64}$/)
  })

  it('injects nothing for none and echoes fixed tokens', async () => {
    assert.strictEqual(await anticheat.getToken('none'), '')
    assert.strictEqual(
      await anticheat.getToken('fixed', 'fixed-token'),
      'fixed-token',
    )
    await assert.rejects(anticheat.getToken('fixed', ''), /requires checkToken/)
  })
})

describe('webr1 /v3/d cipher', () => {
  const PAYLOAD = [
    0, 9, 0, 16, 89, 68, 48, 48, 48, 48, 48, 53, 53, 56, 57, 50, 57, 50, 53, 49,
    0, 5, 0, 4, 107, 27, -60, -89, 3, 36, 0, 8, 57, 52, 51, 52, 50, 99, 51, 100,
    0, 6, 0, 1, 2, 0, 0, 0, 3, 50, 48, 48, 3, 34, 0, 8, 50, 48, 51, 52, 51, 100,
    101, 50, 0, 4, 0, 32, 53, 56, 53, 48, 53, 55, 55, 99, 56, 54, 56, 53, 52,
    99, 100, 53, 98, 102, 50, 53, 55, 51, 51, 54, 101, 101, 52, 57, 51, 52, 48,
    57, 0, 8, 0, 32, 107, 77, 102, 75, 90, 83, 69, 117, 68, 87, 49, 65, 66, 85,
    86, 66, 66, 65, 102, 99, 71, 68, 119, 119, 102, 116, 70, 73, 118, 98, 97,
    79, 0, 2, 0, 32, 98, 100, 53, 100, 50, 102, 57, 55, 51, 101, 102, 55, 52,
    99, 100, 50, 97, 54, 49, 51, 50, 53, 97, 52, 49, 50, 97, 101, 53, 52, 100,
    57, 0, 3, 0, 32, 105, 105, 48, 113, 71, 52, 111, 47, 47, 70, 116, 66, 82,
    85, 82, 81, 65, 85, 98, 100, 84, 87, 103, 107, 75, 115, 81, 77, 43, 101,
    109, 114, 3, 32, 0, 8, 101, 49, 51, 52, 56, 55, 101, 98, 0, 1, 0, 14, 50,
    46, 55, 46, 53, 95, 54, 48, 50, 97, 53, 97, 100, 55, 0, 7, 0, 32, 65, 105,
    68, 83, 90, 122, 105, 73, 87, 114, 86, 66, 85, 86, 86, 81, 69, 69, 98, 99,
    68, 67, 107, 49, 97, 52, 86, 77, 114, 76, 102, 75, 2, -58, 0, 2, 0, 12,
  ]
  const OUT =
    'NQfhNgmsWWa5TrLJWBtVFHfwcC9M9vhe8TnQyDMAybMWonffgruHyvJf6pnTWaTcn6mPO7Gr.fPPMphWwZNiNXZExJJYUfdtBLEy5fTQRHODb5JFrTSQm0lfo1Z8Sjfo67zqBjkZcBFhxinHVZhPVjV4yrwosy2UyDZ0HOplvCq71AZwusua8yGGrmMlDthPpiueQqcobrs7UgddeiUD.HjC/QNFdpM6SMrk6SXfdMslDNgvFd+T4pSEiBcCf1yslF99J2W50a6KIoRzX8xBzMB0Oj64JRybtLXSwaQfPxdE9JYz1aGcFVRy.zKydf746BrlFouELD0V.xkpbxoD5CxTZbZ6KiQExOS/hEE0/FB0gWQDw7gBzYrzZ/TjxQ/Xwy8SsqcEHf/N5R5x/o+lVDHpJmyFMnc4qEfdxB.N+AgEssrR'

  it('matches the api-rs kb vector', () => {
    assert.strictEqual(webr1.encryptBody(PAYLOAD, [2, 2, 3, 3]), OUT)
  })

  it('roundtrips arbitrary payloads', () => {
    const payload = Array.from(
      { length: 300 },
      (_, i) => (((i * 37 + 11) % 256) << 24) >> 24,
    )
    for (const rand of [
      [0, 0, 0, 0],
      [2, 2, 3, 3],
      [-1, 7, 99, -128],
    ]) {
      const encoded = webr1.encryptBody(payload, rand)
      assert.deepStrictEqual(webr1.decryptBody(encoded), payload)
    }
  })

  it('builds a 627-byte fingerprint payload', () => {
    assert.strictEqual(webr1.freshPayload().length, 627)
  })
})
