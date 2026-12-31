import { check } from './common.mjs'

export const defaultTarget = 'zh-Hans'
// Stable BCP 47 keys are also the keys for translations, glossaries and exports.
// Keep the language instructions separate from free-form user content.
export const languages = {
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  'yue-Hant': '粵語（繁體）',
  en: '英语',
  ja: '日语',
  ko: '韩语',
  es: '西班牙语',
  'es-419': '西班牙语（拉美）',
  fr: '法语',
  de: '德语',
  it: '意大利语',
  'pt-BR': '葡萄牙语（巴西）',
  'pt-PT': '葡萄牙语（葡萄牙）',
  ru: '俄语',
  th: '泰语',
  vi: '越南语',
  id: '印度尼西亚语',
  ms: '马来语',
  fil: '菲律宾语',
  ar: '阿拉伯语',
  he: '希伯来语',
  fa: '波斯语',
  hi: '印地语',
  bn: '孟加拉语',
  ur: '乌尔都语',
  tr: '土耳其语',
  uk: '乌克兰语',
  pl: '波兰语',
  nl: '荷兰语',
  cs: '捷克语',
  hu: '匈牙利语',
  sv: '瑞典语',
  da: '丹麦语',
  fi: '芬兰语',
  nb: '挪威语',
  el: '希腊语',
  ro: '罗马尼亚语',
  bg: '保加利亚语',
  sr: '塞尔维亚语',
  hr: '克罗地亚语',
  ca: '加泰罗尼亚语',
  ta: '泰米尔语',
  te: '泰卢固语',
  mr: '马拉地语',
  sw: '斯瓦希里语',
  my: '缅甸语',
  km: '高棉语',
  mn: '蒙古语',
  ne: '尼泊尔语',
  lo: '老挝语',
  uz: '乌兹别克语',
  kk: '哈萨克语',
}
const aliases = {
  zh: 'zh-Hans',
  'zh-CN': 'zh-Hans',
  'zh-TW': 'zh-Hant',
  'zh-HK': 'zh-Hant',
  pt: 'pt-BR',
  yue: 'yue-Hant',
}
export function targetCode(value = defaultTarget) {
  check(typeof value === 'string', '请从目标语言列表选择语言。')
  const code = Object.hasOwn(aliases, value) ? aliases[value] : value
  check(Object.hasOwn(languages, code), '不支持这个目标语言，请使用列表中的语言代码。')
  return code
}
export const targetName = (code) => languages[targetCode(code)]
export const cjk = (code) => ['zh-Hans', 'zh-Hant', 'yue-Hant', 'ja'].includes(code)
