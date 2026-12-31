import test from 'node:test'
import assert from 'node:assert/strict'
import { parseFeed, validFeed } from '../server/jump-feed.mjs'
import { sourceInfo } from '../server/common.mjs'
test('只展示已开放的 Jump+ 条目，排除重复、付费、过期、未来及非原站链接', () => {
  const feed = 'https://shonenjumpplus.com/rss/series/8816'
  const episode = 'https://shonenjumpplus.com/episode/'
  const now = Date.parse('2026-08-21')
  const start = '<giga:freeTermStartDate>2026-01-01</giga:freeTermStartDate>'
  const item = (i, time, href = episode + i) =>
    '<item><title>[' +
    i +
    '話]鉄と星</title><link>' +
    href +
    '</link><author>山田</author>' +
    time +
    '</item>'
  const xml =
    '<rss xmlns:giga="https://example.org"><channel><title>少年ジャンプ＋（鉄と星）</title><link>' +
    episode +
    '1</link>' +
    item(7, '<giga:freeTermStartDate>2027-01-01</giga:freeTermStartDate>') +
    item(6, start) +
    item(5, start, 'https://example.org/episode/888') +
    item(4, start + '<giga:freeTermEndDate>2026-02-03</giga:freeTermEndDate>') +
    item(3, '') +
    item(1, start) +
    item(1, start) +
    '</channel></rss>'
  const d = parseFeed(xml, feed, now)
  assert.deepEqual(
    d.chapters.map((c) => c.chapter),
    ['第 6 话', '第 1 话']
  )
  assert.equal(d.title, '鉄と星')
  assert.equal(d.author, '山田')
  assert.equal(d.seriesKey, sourceInfo(feed).id)
  assert.equal(validFeed(feed + '?x=5#page'), feed)
  assert.equal(validFeed('https://shonenjumpplus.com/r/8816'), '')
  assert.equal(validFeed('https://mangaplus.shueisha.co.jp/titles/100274'), '')
  assert.throws(() => parseFeed('<!DOCTYPE rss><rss/>', feed))
})
