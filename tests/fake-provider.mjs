import http from 'node:http'
import { once } from 'node:events'
export async function mockProvider({ polish, models, translate } = {}) {
  const calls = []
  let slow
  const server = http.createServer(async (req, res) => {
    let data = ''
    for await (const chunk of req) data += chunk
    const body = JSON.parse(data || '{}')
    const c = body.messages?.[0]?.content
    const image = Array.isArray(c)
    const prompt = image ? c[1].text : c
    calls.push({ path: req.url, authorization: req.headers.authorization, image, model: body.model, prompt })
    res.setHeader('Content-Type', 'application/json')
    if (req.url.endsWith('/models'))
      return res.end(JSON.stringify({ data: models || [{ id: 'mock-vision' }, { id: 'mock-writer' }] }))
    if (body.model === 'fail') {
      res.statusCode = 401
      return res.end(JSON.stringify({ error: 'private response' }))
    }
    if (slow) await slow
    const target = prompt?.match(/（([a-zA-Z0-9-]+)）。历史字段名/)?.[1]
    const zh =
      {
        fr: 'Bonjour !',
        de: 'Guten Morgen!',
        ja: 'おはよう',
        en: 'Good morning!',
        ar: 'صباح الخير',
        'zh-Hant': '早安！',
      }[target] || '早上好！'
    const samples = prompt?.split('\n待校对数据\n')[1]
    const blocks =
      polish && samples
        ? polish(JSON.parse(samples))
        : translate
          ? translate(prompt, image)
          : [{ text: 'GOOD MORNING!', zh, box: [40, 40, 300, 300] }]
    const content = JSON.stringify({ blocks })
    res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    calls,
    url: 'http://127.0.0.1:' + server.address().port + '/v1',
    hold() {
      let resolve
      slow = new Promise((r) => {
        resolve = r
      })
      return () => {
        resolve()
        slow = null
      }
    },
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}
