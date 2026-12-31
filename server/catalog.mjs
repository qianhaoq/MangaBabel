import { sourceInfo } from './common.mjs'

const publicFeeds = {
  spyfamily001: '10834108156648240732',
  chainsaw001: '10834108156650024830',
  dandadan001: '3269632237310729745',
  kaiju8001: '13933686331674116114',
}
const entries = [
  ['onepiece001', '海贼王', 'ONE PIECE', '尾田荣一郎', '100020', '1000486'],
  ['spyfamily001', '间谍过家家', 'SPY×FAMILY', '远藤达哉', '', '10834108156648240735'],
  ['chainsaw001', '电锯人', '链锯人 · チェンソーマン', '藤本树', '', '10834108156650024834'],
  ['jujutsu001', '咒术回战', 'Jujutsu Kaisen', '芥见下下', '100034', '1001279'],
  ['dandadan001', '胆大党', 'ダンダダン', '龙幸伸', '', '3269632237310729754'],
  ['aonohako001', '青之箱', 'Blue Box', '三浦糀', '100157', '1009209'],
  ['sakamoto001', '坂本日常', 'SAKAMOTO DAYS', '铃木祐斗', '100127', '1008203'],
  ['kaiju8001', '怪兽 8 号', '怪獣８号', '松本直也', '', '13933686331674116123'],
  ['kimetsu001', '鬼灭之刃', 'Demon Slayer: Kimetsu no Yaiba', '吾峠呼世晴', '100009', '1000303'],
  ['haikyu001', '排球少年！！', 'Haikyu!!', '古馆春一', '100014', '1000331'],
  ['naruto001', '火影忍者', 'Naruto', '岸本齐史', '100018', '1000397'],
  ['drstone001', '石纪元', 'Dr. STONE', '稻垣理一郎 / Boichi', '100010', '1000310'],
  ['bleach001', '死神', 'BLEACH', '久保带人', '100004', '1000184'],
  ['kagurabachi001', '神乐钵', 'Kagurabachi', '外薗健', '100274', '1031311', '第 143 话'],
]
export const catalog = entries.map(([key, title, original, author, series, number, chapter]) => {
  const url = series
    ? 'https://mangaplus.shueisha.co.jp/viewer/' + number
    : 'https://shonenjumpplus.com/episode/' + number
  return {
    ...sourceInfo(url),
    title,
    original,
    author,
    seriesKey: key,
    cover: '/covers/' + key + '.jpg',
    feedUrl: publicFeeds[key] ? 'https://shonenjumpplus.com/rss/series/' + publicFeeds[key] : '',
    seriesUrl: series ? 'https://mangaplus.shueisha.co.jp/titles/' + series : url,
    chapter: chapter || '第 1 话',
    total: 0,
    position: 1,
    translated: 0,
    available: 0,
  }
})
export const starter = catalog.at(-1)
// The official reader includes post-chapter promos in the progress indicator.
starter.total = 17
starter.subtitle = '柳乐邸决战（五）'
export const matchCatalog = (url, seriesUrl, original) =>
  catalog.find(
    (c) =>
      c.url === url ||
      c.seriesUrl === seriesUrl ||
      (seriesUrl && c.feedUrl === seriesUrl) ||
      (original && c.original.toLowerCase() === original.toLowerCase())
  )
