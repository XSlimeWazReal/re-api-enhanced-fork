// 获取游客cookie

const crypto = require('node:crypto')
const ID_XOR_KEY_1 = Buffer.from('3go8&$8*3*3h0k(2)2', 'utf8')
const logger = require('../util/logger.js')

const createOption = require('../util/option.js')
const { generateDeviceId } = require('../util/index')

// 官方客户端用 Base64.URL_SAFE | NO_WRAP，但保留 padding。
// 这里只替换 +/，不能去掉尾部的 =，否则服务端仍会返回 400。
const toBase64Url = (buf) =>
  buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_')

function cloudmusic_dll_encode_id(some_id) {
  const input = Buffer.from(some_id, 'utf8')
  const xored = Buffer.allocUnsafe(input.length)
  for (let i = 0; i < input.length; i++) {
    xored[i] = input[i] ^ ID_XOR_KEY_1[i % ID_XOR_KEY_1.length]
  }
  return toBase64Url(crypto.createHash('md5').update(xored).digest())
}

module.exports = async (query, request) => {
  const deviceId = generateDeviceId()
  const encodedId = toBase64Url(
    Buffer.from(`${deviceId} ${cloudmusic_dll_encode_id(deviceId)}`, 'utf8'),
  )
  const data = {
    username: encodedId,
  }
  let result = await request(
    `/api/register/anonimous`,
    data,
    createOption(query, 'eapi'),
  )
  if (result.body.code === 200) {
    logger.info(
      `Successfully registered anonimous token, deviceId: ${deviceId}`,
    )
    result = {
      status: 200,
      body: {
        ...result.body,
        cookie: result.cookie.join(';'),
      },
      cookie: result.cookie,
    }
  }
  return result
}
