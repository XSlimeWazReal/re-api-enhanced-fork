// 易盾 checkToken source selection and token cache.
//
// Endpoint modules declare a default mode via createOption(query, crypto, mode);
// callers may override it with ?anticheat=... . `none` injects nothing at all,
// `fixed` requires ?checkToken=<token>.
const crypto = require('crypto')
const logger = require('../logger')
const web = require('./web')
const android = require('./android')

const MODES = Object.freeze({
  NONE: 'none',
  WEB: 'web',
  ANDROID: 'android',
  RANDOM: 'random',
  FIXED: 'fixed',
})
const VALID_MODES = new Set(Object.values(MODES))

// Presence-only endpoints should see a stable value, not a new one per request.
const RANDOM_PLACEHOLDER = crypto.randomBytes(32).toString('hex')
const ANDROID_MINT_RETRY_MS = 60 * 1000
let lastAndroidMintFailTs = 0

function httpError(status, message) {
  const error = new Error(message)
  error.status = status
  error.body = { code: status, msg: message }
  return error
}

function resolveMode(endpointMode, query = {}) {
  const requested = query.anticheat
  const mode =
    requested === undefined || requested === null || requested === ''
      ? endpointMode || MODES.NONE
      : String(requested)

  if (!VALID_MODES.has(mode)) {
    throw httpError(400, `unknown anticheat mode: ${mode}`)
  }
  if (mode === MODES.FIXED) {
    const token = query.checkToken
    if (typeof token !== 'string' || !token) {
      throw httpError(400, 'anticheat=fixed requires checkToken')
    }
  }
  return mode
}

async function getToken(mode, checkToken) {
  switch (mode) {
    case MODES.NONE:
      return ''
    case MODES.FIXED:
      if (typeof checkToken !== 'string' || !checkToken) {
        throw httpError(400, 'anticheat=fixed requires checkToken')
      }
      return checkToken
    case MODES.RANDOM:
      return RANDOM_PLACEHOLDER
    case MODES.WEB:
      try {
        return web.buildWebToken(await web.getWebD())
      } catch (error) {
        logger.warn(
          '[anticheat] web token unavailable:',
          error.message || error,
        )
        return ''
      }
    case MODES.ANDROID:
      if (Date.now() - lastAndroidMintFailTs < ANDROID_MINT_RETRY_MS) {
        return android.buildAndroidToken('')
      }
      try {
        return android.buildAndroidToken(await android.getAndroidDt())
      } catch (error) {
        lastAndroidMintFailTs = Date.now()
        logger.warn(
          '[anticheat] android dt mint failed, falling back to offline token:',
          error.message || error,
        )
        return android.buildAndroidToken('')
      }
    default:
      throw httpError(400, `unknown anticheat mode: ${mode}`)
  }
}

module.exports = {
  MODES,
  VALID_MODES,
  RANDOM_PLACEHOLDER,
  resolveMode,
  getToken,
  httpError,
  web,
  android,
}
