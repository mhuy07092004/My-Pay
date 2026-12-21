import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const sql = readFileSync(
  fileURLToPath(new URL('../../../supabase/migrations/0020_ma000009_award_rates.sql', import.meta.url)),
  'utf8',
)

function parseRows() {
  const rows = []
  for (const line of sql.split('\n')) {
    const m = line.match(
      /^\s+\('MA000009', '(fullTime|partTime|casual)', (\d), (\d+), (.+), date '2026-07-01'\)(?:,|;)$/,
    )
    if (!m) continue
    const parts = m[4].split(', ').map((x) => (x === 'null' ? null : Number(x)))
    rows.push({
      st: m[1],
      lv: Number(m[2]),
      age: Number(m[3]),
      wd: parts[0],
      n1: parts[1],
      n2: parts[2],
      sat: parts[3],
      sun: parts[4],
      ph: parts[5],
      ot1: parts[6],
      ot2: parts[7],
      otsun: parts[8],
      otph: parts[9],
    })
  }
  return rows
}

const rows = parseRows()
let fail = 0
const err = (msg) => {
  console.error('FAIL', msg)
  fail++
}

if (rows.length !== 147) err(`expected 147 rows, got ${rows.length}`)

const keys = new Set()
for (const r of rows) {
  const k = `${r.st}|${r.lv}|${r.age}`
  if (keys.has(k)) err(`duplicate ${k}`)
  keys.add(k)
}

for (const r of rows) {
  if (r.n2 !== null || r.otsun !== null || r.otph !== null) err(`night2/ot sunday-ph not null ${r.st} L${r.lv} age${r.age}`)
}

function penNull(r) {
  return r.n1 === null && r.sat === null && r.sun === null && r.ph === null && r.ot1 === null && r.ot2 === null
}

for (const r of rows.filter((x) => x.st === 'fullTime' && x.lv === 0)) {
  if (!penNull(r)) err(`intro FT should have null penalties age ${r.age}`)
}
for (const r of rows.filter((x) => x.st === 'casual' && (x.lv === 0 || x.lv >= 4))) {
  if (!penNull(r)) err(`casual L${r.lv} should have null penalties age ${r.age}`)
}
for (const r of rows.filter((x) => x.st === 'casual' && x.lv >= 1 && x.lv <= 3 && x.age === 21)) {
  if (penNull(r)) err(`casual L${r.lv} adult should have penalties`)
}

const get = (st, lv, age) => rows.find((r) => r.st === st && r.lv === lv && r.age === age)

for (const lv of [1, 2, 3, 4, 5, 6]) {
  const r = get('fullTime', lv, 21)
  const exp = {
    1: [2644, 3041, 3305, 3966, 5949, 3966, 5288],
    2: [2708, 3114, 3385, 4062, 6093, 4062, 5416],
    3: [2797, 3217, 3496, 4196, 6293, 4196, 5594],
    4: [2945, 3387, 3681, 4418, 6626, 4418, 5890],
    5: [3130, 3600, 3913, 4695, 7043, 4695, 6260],
    6: [3213, 3695, 4016, 4820, 7229, 4820, 6426],
  }[lv]
  const g = [r.wd, r.n1, r.sat, r.sun, r.ph, r.ot1, r.ot2]
  if (g.join() !== exp.join()) err(`adult perm L${lv} mismatch ${g} vs ${exp}`)
}

const c1 = get('casual', 1, 21)
if ([c1.wd, c1.n1, c1.sat].join() !== [3305, 3702, 3966].join()) {
  err(`casual L1 adult wd/n1/sat ${[c1.wd, c1.n1, c1.sat]}`)
}

for (const r of rows.filter((x) => x.st === 'fullTime')) {
  const pt = get('partTime', r.lv, r.age)
  if (
    [r.wd, r.n1, r.sat, r.sun, r.ph, r.ot1, r.ot2].join() !==
    [pt.wd, pt.n1, pt.sat, pt.sun, pt.ph, pt.ot1, pt.ot2].join()
  ) {
    err(`FT!=PT L${r.lv} age${r.age}`)
  }
}

const seed2 = readFileSync(
  fileURLToPath(new URL('../../../supabase/migrations/0002_seed_2026_27.sql', import.meta.url)),
  'utf8',
)
if (/MA000009/.test(seed2)) err('0002 must not mention MA000009')

if (fail === 0) console.log('OK: all local checks passed')
process.exit(fail === 0 ? 0 : 1)