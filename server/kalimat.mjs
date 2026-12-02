// «كلمات المجلس»: an arrow-style crossword for up to four players. Clue cells sit inside the grid next to
// their answers (horizontal answers run right-to-left from a clue on their right, vertical ones run down
// from a clue above). On your turn you pick a clue, spell the answer from the letter tiles, and score
// the word in your colour; a wrong answer or the timer passes the turn. Three grids per game.
import {SocialRoom, pick, shuffle} from './social.mjs'
import {CLUES} from './kalimat_words.mjs'

const K = Number(process.env.SOCIAL_SPEED || 1)
const ms = v => Math.max(40, Math.round(v * K))
const T = {turn: 35000, roundEnd: 6000, over: 25000}
const W = 12, H = 6, ROUNDS = 3, HINTS = 2
const norm = s => String(s || '').replace(/[أإآ]/g, 'ا').replace(/[ً-ْـ\s]/g, '')
const DECOYS = 'ابتجحدرزسشعفقكلمنهوي'.split('')

/** Builds a sparse arrow crossword (best of many random tries). */
export function buildGrid(pool = CLUES, tries = 120) {
  let best = null
  for (let t = 0; t < tries; t++) {
    const g = tryGrid(shuffle([...pool]))
    if (!best || g.words.length > best.words.length) best = g
    if (best.words.length >= 13) break
  }
  return best
}
function tryGrid(cands) {
  const cell = new Map(), words = [], key = (x, y) => `${x},${y}`
  const letterAt = (x, y) => cell.get(key(x, y))?.t === 'L' ? cell.get(key(x, y)).ch : ''
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H
  /** Letters of a horizontal word go leftwards from (x0,y) with its clue at x0+1; vertical go down with the clue above. */
  const cellsOf = (dir, x0, y0, n) => Array.from({length: n}, (_, i) => dir === 'h' ? [x0 - i, y0] : [x0, y0 + i])
  const clueOf = (dir, x0, y0) => (dir === 'h' ? [x0 + 1, y0] : [x0, y0 - 1])
  function fits(ans, dir, x0, y0, first) {
    const cs = cellsOf(dir, x0, y0, ans.length), [cx, cy] = clueOf(dir, x0, y0)
    if (!inside(cx, cy) || !cs.every(([x, y]) => inside(x, y))) return -1
    const cc = cell.get(key(cx, cy))
    if (cc && (cc.t !== 'C' || cc.clues.length > 1 || cc.clues.some(c => c.dir === dir))) return -1
    const [ex, ey] = dir === 'h' ? [x0 - ans.length, y0] : [x0, y0 + ans.length]
    if (letterAt(ex, ey)) return -1
    let cross = 0
    for (let i = 0; i < cs.length; i++) {
      const [x, y] = cs[i], c = cell.get(key(x, y))
      if (c) { if (c.t !== 'L' || c.ch !== ans[i]) return -1; cross++; continue }
      // No new letter may touch another letter side by side (would spell a word nobody clued).
      const side = dir === 'h' ? [[x, y - 1], [x, y + 1]] : [[x - 1, y], [x + 1, y]]
      if (side.some(([a, b]) => letterAt(a, b))) return -1
    }
    if (!first && !cross) return -1
    if (cross === cs.length) return -1
    return cross
  }
  function place(entry, dir, x0, y0) {
    const ans = entry.ans, cs = cellsOf(dir, x0, y0, ans.length), [cx, cy] = clueOf(dir, x0, y0), id = words.length
    cs.forEach(([x, y], i) => { if (!cell.has(key(x, y))) cell.set(key(x, y), {t: 'L', ch: ans[i]}) })
    const cc = cell.get(key(cx, cy)) || {t: 'C', clues: []}; cc.clues.push({id, dir}); cell.set(key(cx, cy), cc)
    words.push({id, answer: ans, clue: entry.clue, dir, cells: cs, at: [cx, cy]})
  }
  const items = cands.map(([a, c]) => ({ans: [...norm(a)], clue: c})).filter(e => e.ans.length >= 2 && e.ans.length <= 7)
  const firstI = items.findIndex(e => e.ans.length >= 4 && e.ans.length <= 6)
  const first = items.splice(firstI, 1)[0]
  place(first, 'h', Math.min(W - 2, first.ans.length + 1 + Math.floor(Math.random() * (W - first.ans.length - 1))), 1 + Math.floor(Math.random() * (H - 2)))
  for (let pass = 0; pass < 2 && words.length < 14; pass++) for (const e of [...items]) {
    if (words.length >= 14) break
    let bestFit = null
    for (const dir of ['h', 'v']) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = fits(e.ans, dir, x, y, false)
      if (c > 0 && (!bestFit || c > bestFit.c || (c === bestFit.c && Math.random() < .3))) bestFit = {c, dir, x, y}
    }
    if (bestFit) { place(e, bestFit.dir, bestFit.x, bestFit.y); items.splice(items.indexOf(e), 1) }
  }
  return {w: W, h: H, words}
}

export class KalimatRoom extends SocialRoom {
  constructor(id) { super(id, {game: 'kalimat', maxSeats: 4, minPlayers: 1}); this.reset() }
  reset() { this.round = 0; this.score = {}; this.hints = {}; this.grid = null; this.solved = {}; this.known = new Set(); this.turn = ''; this.pick = -1; this.tiles = []; this.winner = []; this.used = new Set() }

  start() {
    this.reset(); this.log = []
    for (const s of this.players()) { this.score[s] = 0; this.hints[s] = HINTS }
    this.event(`بدأت «كلمات المجلس»: ${ROUNDS} شبكات — اللي يحل أكثر حروف يفوز`, 'start')
    this.turn = this.players()[0]
    this.newRound()
  }
  newRound() {
    this.round++
    const pool = CLUES.filter(([a]) => !this.used.has(a))
    this.grid = buildGrid(pool.length > 40 ? pool : CLUES)
    for (const w of this.grid.words) this.used.add(w.answer.join(''))
    this.solved = {}; this.known = new Set()
    this.event(`🧩 الشبكة ${this.round} من ${ROUNDS}: ${this.grid.words.length} كلمات`, 'info')
    this.beginTurn(this.turn)
  }
  beginTurn(s) { this.turn = s; this.pick = -1; this.tiles = []; this.setPhase('turn', ms(T.turn), `دور ${this.name(s)}`) }
  nextPlayer() { const ps = this.players(); return ps[(ps.indexOf(this.turn) + 1) % ps.length] }
  word(id) { return this.grid?.words[Number(id)] }
  open(w) { return w && this.solved[w.id] === undefined }
  /** Letter tiles for the picked word: its letters plus a few decoys, shuffled (the same for everyone). */
  makeTiles(w) {
    const t = [...w.answer]
    while (t.length < Math.min(12, w.answer.length + 4)) t.push(pick(DECOYS))
    return shuffle(t)
  }

  act(seat, m) {
    if (this.phase !== 'turn') return this.err(seat, 'not_ready')
    if (seat !== this.turn) return this.err(seat, 'not_your_turn')
    const w = this.word(m.word)
    if (m.kind === 'pick') {
      if (!this.open(w)) return this.err(seat, 'invalid_target')
      this.pick = w.id; this.tiles = this.makeTiles(w); return
    }
    if (!w || w.id !== this.pick || !this.open(w)) return this.err(seat, 'invalid_target')
    if (m.kind === 'hint') {
      if (!this.hints[seat]) return this.err(seat, 'used')
      const hidden = w.cells.filter(([x, y]) => !this.known.has(`${x},${y}`))
      if (hidden.length <= 1) return this.err(seat, 'invalid_message')
      const [x, y] = pick(hidden); this.known.add(`${x},${y}`); this.hints[seat]--
      this.event(`💡 ${this.name(seat)} كشف حرفًا`, 'info'); return
    }
    if (m.kind === 'answer') {
      const guess = norm(m.guess), ans = w.answer.join('')
      if (guess !== ans) {
        this.event(`❌ ${this.name(seat)}: «${guess || '…'}» غلط`, 'bad')
        return this.beginTurn(this.nextPlayer())
      }
      const fresh = w.cells.filter(([x, y]) => !this.known.has(`${x},${y}`)).length
      const pts = Math.max(1, fresh)
      this.solved[w.id] = seat; this.score[seat] = (this.score[seat] || 0) + pts
      for (const [x, y] of w.cells) this.known.add(`${x},${y}`)
      this.event(`✅ ${this.name(seat)} حلّ «${ans}» +${pts}`, 'good')
      if (this.grid.words.every(x => this.solved[x.id] !== undefined)) return this.endRound()
      return this.beginTurn(this.nextPlayer())
    }
    this.err(seat, 'invalid_message')
  }

  endRound() {
    this.turn = this.nextPlayer()
    if (this.round >= ROUNDS) {
      const best = Math.max(...Object.values(this.score))
      this.winner = Object.keys(this.score).filter(s => this.score[s] === best)
      this.setPhase('over', ms(T.over), `🏆 ${this.winner.map(s => this.name(s)).join(' و')} ${best} نقطة`)
      return this.event(this.notice, 'win')
    }
    this.setPhase('roundEnd', ms(T.roundEnd), `انتهت الشبكة ${this.round}`)
  }

  timeout() {
    if (this.phase === 'turn') { this.event(`⏱️ انتهى وقت ${this.name(this.turn)}`, 'info'); return this.beginTurn(this.nextPlayer()) }
    if (this.phase === 'roundEnd') return this.newRound()
    if (this.phase === 'over') this.toLobby()
  }

  /** Bots pick a clue they like, then answer right most of the time. */
  botMove(s) {
    if (this.phase !== 'turn' || this.turn !== s) return null
    if (this.pick < 0) {
      const open = this.grid.words.filter(w => this.open(w))
      const score = w => w.cells.filter(([x, y]) => this.known.has(`${x},${y}`)).length / w.cells.length + Math.random() * .6
      return {kind: 'pick', word: open.sort((a, b) => score(b) - score(a))[0]?.id}
    }
    const w = this.word(this.pick), knownShare = w.cells.filter(([x, y]) => this.known.has(`${x},${y}`)).length / w.cells.length
    const right = Math.random() < .5 + knownShare * .4
    return {kind: 'answer', word: w.id, guess: right ? w.answer.join('') : shuffle([...w.answer]).join('') + (w.answer.length < 3 ? 'ا' : '')}
  }

  publicSeat(s) { return {score: this.score[s] || 0, hints: this.hints[s] ?? 0} }
  publicView() {
    if (!this.grid) return {round: this.round, rounds: ROUNDS}
    const reveal = this.phase === 'roundEnd' || this.phase === 'over'
    const words = this.grid.words.map(w => ({id: w.id, clue: w.clue, dir: w.dir, at: w.at, cells: w.cells, len: w.answer.length,
      by: this.solved[w.id] ?? '', letters: w.cells.map(([x, y], i) => (reveal || this.known.has(`${x},${y}`) ? w.answer[i] : ''))}))
    return {round: this.round, rounds: ROUNDS, w: this.grid.w, h: this.grid.h, words, turn: this.turn, pick: this.pick, tiles: this.tiles, winner: this.winner}
  }
}
