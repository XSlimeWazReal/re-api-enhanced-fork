// Probe checkToken acceptance across modes.
//
// Read-only by default (ad_get, radio_like_v1). Write cases only run with
// ALLOW_WRITES=1 and clean up after themselves:
//   - comment_add / comment_reply: post a comment/reply, find it, delete it
//   - share_resource: share a song, then delete the event
//   - yunbei_sign: once per mode; may consume the daily sign
//   - ad_listening_rights_gain: once per mode; may claim a one-time benefit
//
// Usage:
//   COOKIE_JSON=/path/to/cookie.json node scripts/probe-anticheat.js
//   COOKIE_JSON=... ALLOW_WRITES=1 TRIALS=1 \
//     ENDPOINTS=ad_get,comment_add,comment_reply,share_resource \
//     node scripts/probe-anticheat.js
const fs = require('fs')
const os = require('os')
const path = require('path')

const COOKIE_JSON = process.env.COOKIE_JSON
if (!COOKIE_JSON) {
  console.error('COOKIE_JSON is required (path to a JSON cookie object)')
  process.exit(2)
}

const TRIALS = Number(process.env.TRIALS || 3)
const INTERVAL_MS = Number(process.env.INTERVAL_MS || 5000)
const MODES = (process.env.MODES || 'none,random,web,android').split(',')
const ALLOW_WRITES = process.env.ALLOW_WRITES === '1'
const SONG_ID = Number(process.env.SONG_ID || 2058263032)
const SHARE_SONG_ID = Number(process.env.SHARE_SONG_ID || 3466067554)
const PARENT_COMMENT_ID = process.env.PARENT_COMMENT_ID
  ? Number(process.env.PARENT_COMMENT_ID)
  : null
const ENDPOINTS = (process.env.ENDPOINTS || 'ad_get,radio_like_v1').split(',')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Isolate the probe's temp files (xeapi_public_key / neapi_key) before loading
// util/request.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ncm-anticheat-probe-'))
process.env.TMPDIR = tmp

const cookie = JSON.parse(fs.readFileSync(COOKIE_JSON, 'utf8'))
const threadId = `R_SO_4_${SONG_ID}`
const NO_CACHE = { 'Cache-Control': 'no-cache', Pragma: 'no-cache' }
const opts = (mode) => ({
  crypto: 'xeapi',
  cookie,
  anticheat: mode,
  headers: NO_CACHE,
  timeout: 20000,
})

function normalize(res) {
  const body = (res && res.body) || {}
  return {
    status: res && res.status,
    code: body.code,
    message: body.message || body.msg || '',
    cleanupError: body.cleanupError,
  }
}

function normalizeError(error) {
  const body = (error && error.body) || {}
  return {
    status: error && error.status,
    code: body.code,
    message: body.message || body.msg || (error && error.message) || '',
  }
}

async function deleteComment(request, commentId) {
  return request(
    '/api/resource/comments/delete',
    { threadId, commentId },
    {
      crypto: 'xeapi',
      cookie,
      anticheat: 'android',
      headers: NO_CACHE,
      timeout: 20000,
    },
  )
}

async function deleteCommentWithRetry(request, commentId) {
  let lastError
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(attempt === 0 ? 3000 : 2000)
    try {
      return await deleteComment(request, commentId)
    } catch (error) {
      lastError = error
      if (error.status !== 404) throw error
    }
  }
  throw lastError || new Error('comment delete failed')
}

const CASES = {
  ad_get: {
    write: false,
    trials: TRIALS,
    run: ({ request, mode }) =>
      request(
        '/api/ad/get',
        { type_ids: '["400002_0"]', _t: Date.now() },
        opts(mode),
      ),
  },
  radio_like_v1: {
    write: false,
    trials: TRIALS,
    run: ({ request, mode }) =>
      request(
        '/api/v1/radio/like',
        {
          alg: 'itembased',
          trackId: '33894312',
          like: true,
          time: '3',
          source: 'userfm',
          _t: Date.now(),
        },
        opts(mode),
      ),
  },
  share_resource: {
    write: true,
    trials: TRIALS,
    run: async ({ api, mode }) => {
      const res = await api.share_resource({
        cookie,
        type: 'song',
        id: SHARE_SONG_ID,
        msg: '',
        anticheat: mode,
        headers: NO_CACHE,
        timeout: 20000,
      })
      if (res.body && res.body.code === 200 && res.body.id) {
        try {
          await api.event_del({
            cookie,
            evId: res.body.id,
            headers: NO_CACHE,
            timeout: 20000,
          })
        } catch (error) {
          res.body.cleanupError = `event_del: ${error.message || error}`
        }
      }
      return res
    },
  },
  comment_add: {
    write: true,
    trials: TRIALS,
    run: async ({ api, request, mode }) => {
      const content = `anticheat probe add ${mode} ${Date.now()}`
      const res = await api.comment_add({
        cookie,
        type: 0,
        id: SONG_ID,
        content,
        anticheat: mode,
        headers: NO_CACHE,
        timeout: 20000,
      })
      if (res.body && res.body.code === 200) {
        const commentId = res.body.comment && res.body.comment.commentId
        if (commentId) {
          try {
            await deleteCommentWithRetry(request, commentId)
          } catch (error) {
            res.body.cleanupError = `comment delete: ${error.message || error}`
          }
        } else {
          res.body.cleanupError = 'no commentId for cleanup'
        }
      }
      return res
    },
  },
  comment_reply: {
    write: true,
    trials: TRIALS,
    prepare: async ({ api }) => {
      if (PARENT_COMMENT_ID) return PARENT_COMMENT_ID
      const content = `anticheat probe parent ${Date.now()}`
      const res = await api.comment_add({
        cookie,
        type: 0,
        id: SONG_ID,
        content,
        anticheat: 'none',
        headers: NO_CACHE,
        timeout: 20000,
      })
      if (!res.body || res.body.code !== 200) {
        throw new Error(`parent comment failed: ${res.body && res.body.code}`)
      }
      const commentId = res.body.comment && res.body.comment.commentId
      if (!commentId) throw new Error('parent comment has no commentId')
      await sleep(3000)
      return commentId
    },
    cleanup: async ({ request, parentId }) => {
      if (PARENT_COMMENT_ID || !parentId) return
      try {
        await deleteCommentWithRetry(request, parentId)
      } catch (error) {
        console.error('parent comment cleanup failed:', error.message || error)
      }
    },
    run: async ({ api, request, mode, parentId }) => {
      const content = `anticheat probe reply ${mode} ${Date.now()}`
      const reply = () =>
        api.comment_reply({
          cookie,
          type: 0,
          id: SONG_ID,
          cid: parentId,
          content,
          anticheat: mode,
          headers: NO_CACHE,
          timeout: 20000,
        })
      let res = await reply()
      if (
        res.body &&
        res.body.code === 404 &&
        String(res.body.message || res.body.msg || '').includes('16011')
      ) {
        await sleep(3000)
        res = await reply()
      }
      if (res.body && res.body.code === 200) {
        const commentId = res.body.comment && res.body.comment.commentId
        if (commentId) {
          try {
            await deleteCommentWithRetry(request, commentId)
          } catch (error) {
            res.body.cleanupError = `reply delete: ${error.message || error}`
          }
        } else {
          res.body.cleanupError = 'no commentId for cleanup'
        }
      }
      return res
    },
  },
  yunbei_sign: {
    write: true,
    trials: 1,
    run: ({ api, mode }) =>
      api.yunbei_sign({
        cookie,
        anticheat: mode,
        headers: NO_CACHE,
        timeout: 20000,
      }),
  },
  ad_listening_rights_gain: {
    write: true,
    trials: 1,
    run: async ({ api, mode }) => {
      const res = await api.ad_listening_rights_gain({
        cookie,
        reqUid: 'invalid-req-uid',
        contextInfo: '{}',
        creativeType: 0,
        generalRightsInfo: '{}',
        anticheat: mode,
        headers: NO_CACHE,
        timeout: 20000,
      })
      const upstream = res.body && res.body.data ? res.body.data : res.body
      return { status: res.status, body: upstream }
    },
  },
}

async function main() {
  const request = require('../util/request')
  const generateConfig = require('../generateConfig')
  try {
    await generateConfig()
  } catch (error) {
    console.error('generateConfig failed:', error.message || error)
  }
  const api = require('../main')

  const selected = ENDPOINTS.filter((name) => CASES[name])
  const results = {}

  for (const name of selected) {
    const c = CASES[name]
    if (c.write && !ALLOW_WRITES) {
      console.log(`skip ${name}: write case, set ALLOW_WRITES=1`)
      continue
    }
    results[name] = {}
    let parentId = null
    try {
      if (c.prepare) parentId = await c.prepare({ api, request })
    } catch (error) {
      console.error(`${name} prepare failed:`, error.message || error)
      continue
    }
    try {
      for (const mode of MODES) {
        results[name][mode] = []
        const trials = c.trials || TRIALS
        for (let i = 0; i < trials; i++) {
          const started = Date.now()
          try {
            const res = await c.run({ api, request, mode, parentId })
            const item = normalize(res)
            item.ms = Date.now() - started
            results[name][mode].push(item)
            const cleanup = item.cleanupError
              ? ` cleanup=${item.cleanupError}`
              : ''
            console.log(
              `${name} ${mode} ${i + 1}/${trials} -> ${item.status}/${item.code} ${item.message}${cleanup}`.trim(),
            )
          } catch (error) {
            const item = normalizeError(error)
            item.ms = Date.now() - started
            results[name][mode].push(item)
            console.log(
              `${name} ${mode} ${i + 1}/${trials} -> ERR ${item.status}/${item.code} ${item.message}`.trim(),
            )
          }
          if (i + 1 < trials) await sleep(INTERVAL_MS)
        }
      }
    } finally {
      if (c.cleanup) await c.cleanup({ api, request, parentId })
    }
  }

  console.log('\n=== summary ===')
  for (const name of selected) {
    if (!results[name]) continue
    for (const mode of MODES) {
      const items = results[name][mode]
      if (!items) continue
      const codes = {}
      let n250 = 0
      let cleanupErrors = 0
      for (const item of items) {
        const key = String(item.code)
        codes[key] = (codes[key] || 0) + 1
        if (item.code === 250) n250++
        if (item.cleanupError) cleanupErrors++
      }
      console.log(
        `${name} ${mode}: ${items.length} trials, 250=${n250}, cleanupErrors=${cleanupErrors}, codes=${JSON.stringify(codes)}`,
      )
    }
  }

  const out = process.env.OUT || path.join(process.cwd(), '.probe-results.json')
  fs.writeFileSync(out, JSON.stringify(results, null, 2))
  console.log('results:', out)
  fs.rmSync(tmp, { recursive: true, force: true })
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
