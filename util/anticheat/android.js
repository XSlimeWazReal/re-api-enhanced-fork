// Android channel (r=5, a.k.a. v4): register a `dt` once, then sign locally.
const crypto = require('crypto')
const { APP_CONF } = require('../config.json')
const {
  androidNonce,
  androidSign,
  xorEncrypt,
  xorDecrypt,
  ANDROID_R_VERSION,
} = require('./common')
const { postForm } = require('./http')

const DT_TTL_MS = 20 * 3600 * 1000
const REGISTER_PATH = '/v2/m/d'
const PRODUCT_NUMBER = 'YD00000558929251'

// Real 易盾 RSA-1024 public key (PKCS#1 RSAPublicKey), from the 9.6.22 app.
const RSA_KEY = crypto.createPublicKey({
  key: Buffer.from(
    'MIGJAoGBALS9WZIVxbYuTv0Z7PU4D3s8Fv6AXi/MbKiNOCeAX36pEMYImFp4AZI0Ix3WSdiabr8NbwmAtM9FVLt1my8c59vjB1Ct7KVia9AkkeEgcIA6fKx09aWAU6sgJTOl4W/fgv0uJmmZkqJd7pG4355K7XEgrbOu/C0l+Vb8AB91P/6zAgMBAAE=',
    'base64',
  ),
  format: 'der',
  type: 'pkcs1',
})

let cache = null
let inflight = null

function dunDomain() {
  return (APP_CONF.dunDomain || 'https://ac.dun.163.com').replace(/\/+$/, '')
}

function buildReport(overrides = {}) {
  return {
    0: '200',
    4: crypto.randomBytes(16).toString('hex'),
    5: String(Math.floor(Date.now() / 1000)),
    9: PRODUCT_NUMBER,
    d: crypto.randomBytes(16).toString('hex'),
    t: ANDROID_R_VERSION,
    ...overrides,
  }
}

function buildAndroidTokenWith(dt, tsMs, uuid, withSig = true) {
  const b = androidNonce(tsMs, uuid)
  const payload = { r: ANDROID_R_VERSION, d: dt, b }
  if (withSig) payload.t = androidSign(dt, b)
  return xorEncrypt(Buffer.from(JSON.stringify(payload)))
}

function buildAndroidToken(dt) {
  return buildAndroidTokenWith(dt, Date.now(), crypto.randomBytes(8), true)
}

function decryptAndroidToken(token) {
  return xorDecrypt(token)
}

async function mintAndroidDt(overrides = {}) {
  const plain = Buffer.from(JSON.stringify(buildReport(overrides)))
  const key = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv('aes-128-ecb', key, null)
  const rdata = Buffer.concat([cipher.update(plain), cipher.final()])
  const rk = crypto.publicEncrypt(
    { key: RSA_KEY, padding: crypto.constants.RSA_PKCS1_PADDING },
    key,
  )
  const body =
    'd=' +
    encodeURIComponent(
      JSON.stringify({
        rdata: rdata.toString('base64'),
        rk: rk.toString('base64'),
      }),
    )
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent': 'okhttp/3.12.13',
    'Content-Length': Buffer.byteLength(body),
  }

  const response = await postForm(dunDomain() + REGISTER_PATH, body, headers)
  if (response.status !== 200) {
    throw new Error(
      `android dt http ${response.status}: ${response.body.slice(0, 200)}`,
    )
  }
  let data
  try {
    data = JSON.parse(response.body)
  } catch (error) {
    throw new Error(`android dt json: ${error.message}`)
  }
  const dt = data && data.result && data.result.dt
  if (typeof dt !== 'string' || !dt) {
    throw new Error(
      `android dt: response has no dt (${response.body.slice(0, 200)})`,
    )
  }
  return dt
}

async function getAndroidDt({ force = false } = {}) {
  if (force) cache = null
  if (cache && Date.now() - cache.ts < DT_TTL_MS) return cache.dt
  if (!inflight) {
    inflight = mintAndroidDt()
      .then((dt) => {
        cache = { dt, ts: Date.now() }
        return dt
      })
      .finally(() => {
        inflight = null
      })
  }
  return inflight
}

function invalidateAndroidDt() {
  cache = null
}

module.exports = {
  DT_TTL_MS,
  buildAndroidToken,
  buildAndroidTokenWith,
  decryptAndroidToken,
  mintAndroidDt,
  getAndroidDt,
  invalidateAndroidDt,
  buildReport,
}
