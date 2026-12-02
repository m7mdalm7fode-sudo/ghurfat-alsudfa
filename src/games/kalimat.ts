import {portraitURL} from '../ui/pixel'
import {esc, mountSocial, type Ctx, type GameDef} from './social'

/**
 * «كلمات المجلس»: an arrow crossword for up to four players. The grid sits on the right; the left panel
 * shows the players, the picked clue, the answer slots and the letter tiles.
 */
type Word = {id: number; clue: string; dir: 'h' | 'v'; at: [number, number]; cells: [number, number][]; len: number; by: string; letters: string[]}
const ORDER = ['p1', 'p2', 'p3', 'p4']
const COLOR: Record<string, string> = {p1: '#d9b26a', p2: '#7fa6d6', p3: '#7fbf8e', p4: '#d48a8a'}
const TOTAL: Record<string, number> = {turn: 35000, roundEnd: 6000, over: 25000}
const isEmoji = (s: string) => /\p{Extended_Pictographic}/u.test(s) && s.length <= 4
/** What the player is spelling: for each slot, the tile index used (or null). Client-only. */
const entry = {word: -1, tiles: '', fill: [] as (number | null)[]}

const rules = `<h4>الفكرة</h4><ul>
<li>شبكة كلمات متقاطعة فيها خانات تلميح: كلام أو صورة. السهم يوضح وين يبدأ الجواب — لليسار أو لتحت.</li>
<li>من ١ إلى ٤ لاعبين، والبوت يكمّل الناقص.</li></ul>
<h4>دورك</h4><ul>
<li>اضغط على أي تلميح، تطلع لك تحت حروف الجواب مخلوطة مع حروف زايدة. رتّبها واضغط ✓.</li>
<li>الصح: الكلمة تنكتب بلونك وتاخذ نقطة لكل حرف جديد. الغلط أو خلوص الوقت: الدور للي بعدك.</li>
<li>الحروف اللي انحلّت من كلمة ثانية تجيك جاهزة. ومعك تلميحين 💡 في اللعبة يكشفون حرف.</li></ul>
<h4>الفوز</h4><ul><li>ثلاث شبكات، وأكثر واحد نقاط يفوز.</li></ul>`

function currentWord(s: Ctx['state']): Word | undefined { return s.pick >= 0 ? (s.words as Word[])?.[s.pick] : undefined }

/** Letters currently in the answer slots ('' where empty). */
function spelled(s: Ctx['state'], w: Word) {
  return w.letters.map((known, i) => known || (entry.fill[i] != null ? s.tiles[entry.fill[i]!] : ''))
}
function syncEntry(s: Ctx['state']) {
  const w = currentWord(s), tiles = (s.tiles || []).join('')
  if (!w) { entry.word = -1; entry.fill = []; return }
  if (entry.word !== w.id || entry.tiles !== tiles) { entry.word = w.id; entry.tiles = tiles; entry.fill = w.letters.map(() => null) }
  // Letters revealed meanwhile (a hint) free the tile that was in that slot.
  w.letters.forEach((k, i) => { if (k) entry.fill[i] = null })
}

const def: GameDef = {
  id: 'kalimat', title: 'كلمات المجلس', titleHTML: 'كلمات <em>المجلس</em>', theme: 'istiraha',
  eyebrow: 'كلمات متقاطعة جماعية · من ١ إلى ٤ لاعبين · البوت يكمّل الناقص',
  tagline: 'تلميحات من ديرتنا: من الدلة والبشت إلى النوخذة والعرضة. اختر تلميح، رتّب حروفه، وخلّ الشبكة تتلوّن باسمك.',
  rules, lineup: ORDER, lobbyNote: 'تقدرون تلعبون من واحد لأربعة، وتضيفون بوتات',
  timerTotal: p => TOTAL[p] || 30000,
  mood: () => 'night',
  seat(id) { return {char: id} },
  phaseText(c) { const s = c.state; return s.phase === 'turn' ? (s.turn === c.me ? 'دورك' : `دور ${s.seats[s.turn]?.name || ''}`) : '' },
  roleChip: () => '',
  dock: () => '',

  paint(el, c) {
    const s = c.state, me = c.me, myTurn = s.phase === 'turn' && s.turn === me
    if (!el.querySelector('.kw')) el.innerHTML = '<div class="kw"><div class="kps"></div><div class="board"></div><div class="side"><div class="kclue"></div><div class="kslots"></div><div class="ktiles"></div><div class="kacts"></div></div><div class="kover"></div></div>'
    const $ = (q: string) => el.querySelector<HTMLElement>(q)!
    const set = (node: HTMLElement, html: string) => { if (node.dataset.html !== html) { node.dataset.html = html; node.innerHTML = html } }
    syncEntry(s)
    const words = (s.words || []) as Word[], w = currentWord(s)
    $('.kw').classList.toggle('picking', s.phase === 'turn' && Boolean(w))
    // The panel floats over the half of the grid away from the picked word, so the word stays visible.
    if (w) { const mx = w.cells.reduce((n, [x]) => n + x, 0) / w.cells.length; $('.side').dataset.at = mx < s.w / 2 ? 'r' : 'l' }

    // Players and scores.
    set($('.kps'), ORDER.filter(id => s.seats[id]).map(id => {
      const p = s.seats[id], turn = s.phase === 'turn' && s.turn === id
      return `<div class="kp ${turn ? 'turn' : ''}" style="--pc:${COLOR[id]}"><img src="${portraitURL(id)}" alt=""><span>${esc(id === me ? 'أنت' : p.name)}</span><b>${p.score ?? 0}</b></div>`
    }).join('') + `<span class="kstat">${s.phase === 'turn' && !w ? (myTurn ? '👆 دورك — اختر تلميح من الشبكة' : `${esc(s.seats[s.turn]?.name || '')} يختار…`) : ''}</span>` + (s.round ? `<span class="kround">الشبكة ${s.round}/${s.rounds}</span>` : ''))

    // Board.
    if (s.w) {
      const grid: Record<string, {kind: 'L' | 'C'; html: string; cls: string; w: number}> = {}
      const sel = new Set((w?.cells || []).map(([x, y]) => `${x},${y}`))
      for (const wd of words) {
        wd.cells.forEach(([x, y], i) => {
          const k = `${x},${y}`, prev = grid[k], letter = wd.letters[i] || prev?.html || ''
          const owner = (prev?.cls.match(/own-(p\d)/)?.[1] ?? '') || wd.by
          // Tapping a letter cell picks a word through it that is still open.
          const pickId = prev && (!wd.by ? !words[prev.w]?.by : true) && !words[prev.w]?.by ? prev.w : wd.id
          grid[k] = {kind: 'L', html: letter, cls: `${owner ? `own-${owner}` : ''} ${sel.has(k) ? 'sel' : ''}`, w: pickId}
        })
        const k = `${wd.at[0]},${wd.at[1]}`, arrow = wd.dir === 'h' ? '◀' : '▼'
        const part = `<span class="cl ${wd.by ? 'done' : ''} ${w?.id === wd.id ? 'on' : ''} ${isEmoji(wd.clue) ? 'emo' : ''}" data-w="${wd.id}">${esc(wd.clue)}<i>${arrow}</i></span>`
        grid[k] = {kind: 'C', html: (grid[k]?.html || '') + part, cls: '', w: wd.id}
      }
      let cells = ''
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
        const g = grid[`${x},${y}`]
        if (!g) cells += '<div class="kc e"></div>'
        else if (g.kind === 'C') cells += `<div class="kc c n${(g.html.match(/class="cl/g) || []).length}">${g.html}</div>`
        else {
          const owner = g.cls.match(/own-(p\d)/)?.[1]
          cells += `<div class="kc l ${g.cls}" ${owner ? `style="--pc:${COLOR[owner]}"` : ''} data-w="${g.w}">${g.html}</div>`
        }
      }
      set($('.board'), `<div class="kgrid" style="--cols:${s.w};--rows:${s.h}">${cells}</div>`)
    } else set($('.board'), '')

    // Clue, slots, tiles and buttons.
    const turnName = esc(s.seats[s.turn]?.name || '')
    let clue = '', slots = '', tiles = '', acts = ''
    if (s.phase === 'turn') {
      if (w) {
        clue = `<div class="kq ${isEmoji(w.clue) ? 'emo' : ''}">${esc(w.clue)}</div>`
        const letters = spelled(s, w)
        slots = letters.map((ch, i) => `<button class="ks ${w.letters[i] ? 'lock' : ''}" data-slot="${i}" ${myTurn && !w.letters[i] && ch ? '' : 'disabled'}>${ch || ''}</button>`).join('')
        const used = new Set(entry.fill.filter(x => x != null) as number[])
        tiles = (s.tiles as string[]).map((ch, i) => `<button class="kt" data-tile="${i}" ${myTurn && !used.has(i) ? '' : 'disabled'}>${used.has(i) ? '' : ch}</button>`).join('')
        if (myTurn) {
          const full = letters.every(Boolean), hints = s.seats[me]?.hints ?? 0
          acts = `<button class="kb hint" data-pick="hint" ${hints ? '' : 'disabled'}>💡 ${hints}</button><button class="kb del" data-pick="del">⌫</button><button class="kb ok" data-pick="check" ${full ? '' : 'disabled'}>✓ تحقق</button>`
        } else clue += `<p class="khint">${turnName} يحاول…</p>`
      }
    }
    set($('.kclue'), clue); set($('.kslots'), slots); set($('.ktiles'), tiles); set($('.kacts'), acts)

    // Between grids / end of game.
    let over = ''
    if (s.phase === 'roundEnd' || s.phase === 'over') {
      const rows = ORDER.filter(id => s.seats[id]).sort((a, b) => (s.seats[b].score || 0) - (s.seats[a].score || 0))
        .map(id => `<li style="--pc:${COLOR[id]}"><img src="${portraitURL(id)}" alt=""><span>${esc(id === me ? 'أنت' : s.seats[id].name)}</span><b>${s.seats[id].score || 0}</b></li>`).join('')
      over = `<div class="kres"><b>${s.phase === 'over' ? (s.winner?.includes(me) ? '🏆 فزت!' : `🏆 ${esc(s.winner.map((x: string) => s.seats[x]?.name).join(' و'))}`) : `انتهت الشبكة ${s.round} — الجاية بعد لحظات`}</b><ol>${rows}</ol></div>`
    }
    set($('.kover'), over)
  },

  onSeat() {},
  onAction(el, c) {
    const s = c.state, w = currentWord(s)
    if (el.dataset.w != null && el.dataset.w !== '') {
      const target = (s.words as Word[])[Number(el.dataset.w)]
      if (s.phase === 'turn' && s.turn === c.me && target && !target.by) c.send({kind: 'pick', word: target.id})
      return
    }
    if (!w) return
    if (el.dataset.tile != null) {
      const i = Number(el.dataset.tile), slot = w.letters.findIndex((k, j) => !k && entry.fill[j] == null)
      if (slot >= 0 && !entry.fill.includes(i)) { entry.fill[slot] = i; c.sfx('click') }
      return c.render()
    }
    if (el.dataset.slot != null) { entry.fill[Number(el.dataset.slot)] = null; return c.render() }
    const p = el.dataset.pick
    if (p === 'del') { for (let j = entry.fill.length - 1; j >= 0; j--) if (entry.fill[j] != null) { entry.fill[j] = null; break } return c.render() }
    if (p === 'hint') return c.send({kind: 'hint', word: w.id})
    if (p === 'check') c.send({kind: 'answer', word: w.id, guess: spelled(s, w).join('')})
  },
  changed(prev, c) {
    const s = c.state
    if (!prev) return
    const solvedNow = ((s.words || []) as Word[]).filter(w => w.by && !(prev.words as Word[] | undefined)?.[w.id]?.by)
    if (solvedNow.length && prev.round === s.round) c.sfx(solvedNow.some(w => w.by === c.me) ? 'win' : 'heal')
    if (prev.turn !== s.turn && s.turn === c.me && s.phase === 'turn') c.sfx('rack')
    if (prev.phase !== s.phase && s.phase === 'over') c.sfx(s.winner?.includes(c.me) ? 'win' : 'lose')
  },
}

export function mountKalimat() { mountSocial(def) }
