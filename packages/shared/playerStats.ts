import type { HistoryEntry } from './profileStorage'
import type { GameSystem } from './playHistory'

export const minute = 60000
export type Identity = { system: GameSystem; gameId: string }
export const identity = (g: Identity) => g.system + ':' + g.gameId
export type Activity = Identity & { day: string; ms: number; launches: number; last: number; hours: number[] }
export type Session = Identity & { id: string; start: number; end: number; ms: number }
export type Award = { id: string; name: string; xp: number; at: number; period?: string; game?: string }
export type Progress = {
  awards: Record<string, Award>
  days: string[]
  choices: Record<string, number[]>
  reunion?: boolean
}
export const emptyProgress = (): Progress => ({ awards: {}, days: [], choices: {} })
export const labels: Record<GameSystem, string> = {
  nes: 'NES',
  arcade: '街机',
  gba: 'GBA / GB',
  sfc: 'SFC',
  ps1: 'PS1',
  psp: 'PSP',
}
const pad = (n: number) => String(n).padStart(2, '0')
export function dayKey(at = Date.now()) {
  const d = new Date(at)
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
}
export function shift(day: string, offset: number) {
  const d = new Date(day + 'T12:00:00')
  return dayKey(d.setDate(d.getDate() + offset))
}
export function weekStart(day: string) {
  return shift(day, -(new Date(day + 'T12:00:00').getDay() + 6) % 7)
}
export function duration(ms: number) {
  const m = Math.floor(ms / minute)
  return m >= 60 ? Math.floor(m / 60) + '时' + (m % 60) + '分' : m ? m + '分' : Math.floor(ms / 1000) + '秒'
}
export function streak(days: string[], today: string) {
  let run = 0,
    best = 0,
    previous = ''
  for (const day of [...new Set(days)].sort()) {
    run = previous && shift(previous, 1) === day ? run + 1 : 1
    best = Math.max(best, run)
    previous = day
  }
  return { best, current: previous === today || previous === shift(today, -1) ? run : 0 }
}

// Split effective play time at local hour boundaries, including midnight.
export function slices(at: number, elapsed: number) {
  const result = []
  let start = at - elapsed
  do {
    const d = new Date(start)
    const hour = d.getHours()
    const end = Math.min(at, d.setHours(hour + 1, 0, 0, 0), start + 3600000)
    result.push({ day: dayKey(start), hour, ms: end - start, end })
    start = end
  } while (start < at)
  return result
}

export function summarize(rows: Activity[]) {
  const games = new Map<string, Identity & { ms: number; launches: number; days: number; last: number }>()
  const platforms = new Map<GameSystem, number>()
  const dates = new Map<string, number>()
  const hours = Array<number>(24).fill(0)
  let ms = 0,
    launches = 0
  for (const r of rows) {
    const id = identity(r)
    const g = games.get(id) ?? { system: r.system, gameId: r.gameId, ms: 0, launches: 0, days: 0, last: 0 }
    g.ms += r.ms
    g.launches += r.launches
    g.last = Math.max(g.last, r.last)
    if (r.ms) g.days++
    games.set(id, g)
    ms += r.ms
    launches += r.launches
    if (r.ms) {
      dates.set(r.day, (dates.get(r.day) ?? 0) + r.ms)
      platforms.set(r.system, (platforms.get(r.system) ?? 0) + r.ms)
      r.hours.forEach((v, i) => (hours[i] += v))
    }
  }
  return { games, platforms, dates, hours, ms, launches }
}

export function achievements(history: HistoryEntry[], favorites: number, state: Progress) {
  const list: { id: string; name: string; goal: number; value: number; text: string; tier: number; xp: number }[] = []
  function group(id: string, names: string[], goals: number[], value: number, description: (n: number) => string) {
    goals.forEach((goal, i) =>
      list.push({
        id: id + goal,
        name: names[i],
        goal,
        value,
        text: description(goal),
        tier: i,
        xp: [10, 30, 80, 200][i],
      }),
    )
  }
  const played = history.filter((g) => g.lastPlayedAt > 0)
  const explored = played.filter((g) => g.totalPlayTimeMs >= minute)
  const total = played.reduce((sum, g) => sum + g.totalPlayTimeMs, 0)
  group('start', ['初次见面'], [1], played.length, () => '首次成功启动游戏')
  group(
    'games',
    ['初探游戏厅', '十里挑一', '游戏探索家', '百款图鉴'],
    [3, 10, 50, 100],
    explored.length,
    (n) => '玩过 ' + n + ' 款游戏，每款至少 1 分钟',
  )
  group(
    'systems',
    ['跨界旅行', '四海漫游', '全能玩家'],
    [2, 4, 6],
    new Set(explored.map((g) => g.system)).size,
    (n) => '探索 ' + n + ' 个平台，每个平台至少一款玩满 1 分钟',
  )
  group(
    'hours',
    ['午后时光', '沉浸其中', '百战老兵', '千时传奇'],
    [1, 10, 100, 1000],
    Math.floor(total / 3600000),
    (n) => '累计游玩 ' + n + ' 小时',
  )
  group(
    'loyal',
    ['再来一局', '老朋友', '心头好', '永恒经典'],
    [1, 10, 50, 100],
    Math.floor(played.reduce((v, g) => Math.max(v, g.totalPlayTimeMs), 0) / 3600000),
    (n) => '同一款游戏玩满 ' + n + ' 小时',
  )
  group(
    'days',
    ['常来常往', '月度常客', '百日旅程', '岁月留声'],
    [3, 30, 100, 365],
    state.days.length,
    (n) => '累计活跃 ' + n + ' 天',
  )
  group(
    'streak',
    ['三日之约', '日常陪伴', '风雨无阻', '长久相伴'],
    [3, 7, 14, 30],
    streak(state.days, dayKey()).best,
    (n) => '连续游玩 ' + n + ' 天',
  )
  group('fav', ['心动收藏', '收藏家', '私人展馆'], [1, 10, 50], favorites, (n) => '收藏 ' + n + ' 款游戏')
  group(
    'finish',
    ['故事的结尾', '完结篇', '通关达人'],
    [1, 5, 20],
    history.filter((g) => g.status === '已通关').length,
    (n) => '标记 ' + n + ' 款游戏为已通关',
  )
  group(
    'review',
    ['留下足迹', '游戏评论家', '回忆录'],
    [1, 5, 20],
    history.filter((g) => g.rating).length,
    (n) => '为 ' + n + ' 款游戏评分',
  )
  group(
    'quest',
    ['接受挑战', '任务达人', '挑战大师', '功勋满墙'],
    [1, 10, 50, 100],
    Object.values(state.awards).filter((a) => a.period).length,
    (n) => '完成 ' + n + ' 项挑战',
  )
  group('return', ['久别重逢'], [1], Number(!!state.reunion), () => '间隔 30 天再次游玩同一款游戏')
  const names = ['重返童年', '投币开始', '口袋旅途', '十六位时光', '光盘时代', '随身乐园']
  ;(['nes', 'arcade', 'gba', 'sfc', 'ps1', 'psp'] as const).forEach((system, i) => {
    group(
      system,
      [names[i], labels[system] + ' 达人'],
      [1, 60],
      Math.floor(played.filter((g) => g.system === system).reduce((v, g) => v + g.totalPlayTimeMs, 0) / minute),
      (n) => labels[system] + ' 累计 ' + n + ' 分钟',
    )
  })
  return list
}

export function challenges(today: string, rows: Activity[], state: Progress, history: HistoryEntry[]) {
  const available = history.filter(g => g.game || g.lastPlayedAt)
  const systems = new Set(available.map(g => g.system))

  return [
    { period: '每日', start: today, scale: 1, xp: 10 },
    { period: '每周', start: weekStart(today), scale: 3, xp: 40 },
    { period: '每月', start: today.slice(0, 8) + '01', scale: 6, xp: 100 },
  ].map(({ period, start, scale, xp }) => {
    const key = period + start
    const stats = summarize(rows.filter((r) => r.day >= start && r.day <= today))
    const games = [...stats.games.values()]
    const pool = [
      ['畅玩时光', Math.floor(stats.ms / minute), 10 * scale, '累计游玩', '分钟'],
      ['换换口味', games.filter((g) => g.ms >= minute).length, scale + 1, '每款至少 1 分钟，探索', '款'],
      [
        '专心致志',
        Math.floor(games.reduce((n, g) => Math.max(n, g.ms), 0) / minute),
        5 * scale,
        '同一款游戏累计',
        '分钟',
      ],
      ['轻松开局', Math.floor(stats.ms / minute), 3 * scale, '累计游玩', '分钟'],
      [
        '经典重温',
        Math.floor(games.reduce((n, g) => Math.max(n, g.ms), 0) / minute),
        15 * scale,
        '同一款游戏累计',
        '分钟',
      ],
      ['游戏之夜', Math.floor(stats.ms / minute), 25 * scale, '累计游玩', '分钟'],
    ] as [string, number, number, string, string][]
    if (scale > 1)
      pool.push(
        ['常来坐坐', stats.dates.size, scale, '活跃', '天'],
        [
          '跨平台之旅',
          new Set(games.filter((g) => g.ms >= minute).map((g) => g.system)).size,
          2,
          '每个平台一款满 1 分钟，探索',
          '个平台',
        ],
      )
    const seed = Math.floor(Date.parse(start) / 86400000)
    // Keep the initial selection stable throughout a period and after restarts.
    const explore = available.length >= scale + 1 && seed % 2 === 0
    const crossPlatform = systems.size >= 2 && seed % 2 !== 0
    const choices = state.choices[key] ?? [0, explore ? 1 : 2, scale === 1 ? 3 + Math.abs(seed % 3) : crossPlatform ? 7 : 6]
    const tasks = choices.map((index, slot) => {
      const [name, value, goal, text, unit] = pool[index]
      const id = key + '-' + slot
      return { id, name, value, goal, text: text + ' ' + goal + ' ' + unit, xp, done: !!state.awards[id] }
    })
    return { period, key, choices, tasks, size: pool.length }
  })
}

export function playerLevel(awards: Award[]) {
  const xp = awards.reduce((v, a) => v + a.xp, 0)
  const level = Math.min(100, 1 + Math.floor(xp / 100))
  const titles = ['初心玩家', '怀旧新秀', '经典爱好者', '街机达人', '复古专家', '游戏大师', '传奇玩家', '时代收藏家']
  const title = titles[[1, 5, 10, 20, 30, 50, 80, 100].filter((n) => level >= n).length - 1]
  return { xp, level, title }
}

export function monthlyBadge(month: string) {
  const themes = [
    '新春开局',
    '街机巡游',
    '像素花园',
    '掌机远足',
    '经典重温',
    '童年时光',
    '暑期冒险',
    '夏夜游戏厅',
    '开学季',
    '金秋收藏',
    '怀旧之旅',
    '年末嘉年华',
  ]
  return themes[Number(month.slice(5, 7)) - 1]
}
export function badges(awards: Award[]) {
  const months = new Map<string, number>()
  for (const a of awards) {
    if (a.period !== '每月') continue
    const month = a.id.slice(2, 9)
    months.set(month, (months.get(month) ?? 0) + 1)
  }
  return [...months].filter(([, count]) => count === 3).map(([month]) => ({ month, name: monthlyBadge(month) }))
}
