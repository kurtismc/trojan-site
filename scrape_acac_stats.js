// Scrape ACAC men's basketball per-player stats for 2025-26 season.
// Writes one JSON per team to hoops-coach/data/opponents/<slug>-stats.json

const fs = require('fs');
const path = require('path');

const HOOPS = 'C:\\Users\\kurtismc\\OneDrive - Microsoft\\Documents\\hoops-coach';
const OUT_DIR = path.join(HOOPS, 'data', 'opponents');

const TEAMS = [
  { slug: 'ambrose-lions',          teamId: 'wdjmd9xerqzo4lgz', code: 'AMB'  },
  { slug: 'augustana-vikings',      teamId: 'oeagymri4fivufs1', code: 'UAA'  },
  { slug: 'briercrest-clippers',    teamId: '0lb0a3t2cf2e8cim', code: 'BC'   },
  { slug: 'concordia-thunder',      teamId: 'vi1961vluqwoqp2x', code: 'CUE'  },
  { slug: 'keyano-huskies',         teamId: 'souo8z46c143jwh2', code: 'KC'   },
  { slug: 'kings-eagles',           teamId: '58jo0xzeglebp9x4', code: 'TKU'  },
  { slug: 'lakeland-rustlers',      teamId: 'bjmwde1w498bao3k', code: 'LAKE' },
  { slug: 'lethbridge-kodiaks',     teamId: 'l0h066ugfozy5cei', code: 'LPK'  },
  { slug: 'medicine-hat-rattlers',  teamId: 'usfbjgky4adov2do', code: 'MHC'  },
  { slug: 'nait-ooks',              teamId: 'c6dayauw06pgcsfq', code: 'NAIT' },
  { slug: 'northwestern-wolves',    teamId: 'bz8i8jd84ftp7pt9', code: 'NWP'  },
  { slug: 'olds-broncos',           teamId: 'qximkaue6v21212t', code: 'OC'   },
  { slug: 'red-deer-kings',         teamId: '6lxlhhtgv2xxi1z3', code: 'RDP'  },
  { slug: 'sait-trojans',           teamId: '510x0nydsqxjs5s0', code: 'SAIT' },
  { slug: 'stmu-lightning',         teamId: 'unm83omaew8lo9pz', code: 'STMU' },
];

function urlFor(teamId, pos, sort) {
  return `https://acac.ab.ca/sports/mbkb/2025-26/players?teamId=${teamId}&pos=${pos}&r=0&sort=${sort}`;
}

function decode(s) {
  return s
    .replace(/&nbsp;?/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(s) { return s.replace(/<[^>]+>/g, ' '); }

// Extract first <table>...</table> after <tbody> rows. Return array of arrays of cell strings.
function extractRows(html) {
  // Find the first <tbody>...</tbody>
  const bodyMatch = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/);
  if (!bodyMatch) return [];
  const body = bodyMatch[1];
  const rows = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
  let m;
  while ((m = rowRe.exec(body)) !== null) {
    const row = m[1];
    const cellRe = /<td[^>]*>([\s\S]*?)<\/td>/g;
    const cells = [];
    let cm;
    while ((cm = cellRe.exec(row)) !== null) {
      cells.push(decode(stripTags(cm[1])));
    }
    if (cells.length) rows.push(cells);
  }
  return rows;
}

async function fetchHtml(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 trojan-stats-scraper'
    }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return await res.text();
}

function num(s) {
  if (s == null) return null;
  s = String(s).trim();
  if (s === '' || s === '-') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseMakeAtt(s) {
  if (!s) return { m: 0, a: 0 };
  const m = s.match(/(\d+)\s*-\s*(\d+)/);
  if (!m) return { m: 0, a: 0 };
  return { m: Number(m[1]), a: Number(m[2]) };
}

function round1(n) {
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 10) / 10;
}

// ST row layout (13 cells): Rk, Name, Team, gp, gs, min, fg, fgPct, 3pt, 3ptPct, ft, ftPct, pts
function parseShooting(rows) {
  const out = {};
  for (const r of rows) {
    if (r.length < 13) continue;
    const name = r[1];
    if (!name) continue;
    const fg = parseMakeAtt(r[6]);
    const tp = parseMakeAtt(r[8]);
    const ft = parseMakeAtt(r[10]);
    out[name] = {
      name,
      gp: num(r[3]) || 0,
      gs: num(r[4]) || 0,
      min: num(r[5]) || 0,
      fgm: fg.m, fga: fg.a, fgPct: num(r[7]),
      tpm: tp.m, tpa: tp.a, tpPct: num(r[9]),
      ftm: ft.m, fta: ft.a, ftPct: num(r[11]),
      pts: num(r[12]) || 0,
    };
  }
  return out;
}

// BT row layout (16 cells): Rk, Name, Team, gp, gs, min, off, def, reb, pf, dq, ast, to, a/to, stl, blk
function parseBallControl(rows) {
  const out = {};
  for (const r of rows) {
    if (r.length < 16) continue;
    const name = r[1];
    if (!name) continue;
    out[name] = {
      name,
      gp: num(r[3]) || 0,
      gs: num(r[4]) || 0,
      min: num(r[5]) || 0,
      oreb: num(r[6]) || 0,
      dreb: num(r[7]) || 0,
      reb: num(r[8]) || 0,
      pf: num(r[9]) || 0,
      ast: num(r[11]) || 0,
      to: num(r[12]) || 0,
      stl: num(r[14]) || 0,
      blk: num(r[15]) || 0,
    };
  }
  return out;
}

function loadRosterFullNames(slug) {
  // Try the data/opponents/<slug>.json file first
  const jsonPath = path.join(OUT_DIR, `${slug}.json`);
  const names = [];
  if (fs.existsSync(jsonPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      if (Array.isArray(data.roster)) {
        for (const p of data.roster) {
          if (p && p.name) names.push({ full: p.name, number: p.number || null });
        }
      }
    } catch (_) {}
  }
  // For sait-trojans, also pull from my-team/roster.md
  if (slug === 'sait-trojans') {
    const rosterMd = path.join(HOOPS, 'my-team', 'roster.md');
    if (fs.existsSync(rosterMd)) {
      const txt = fs.readFileSync(rosterMd, 'utf8');
      const lines = txt.split('\n').filter(l => /^\|\s*\d+\s*\|/.test(l));
      for (const line of lines) {
        const cells = line.split('|').map(c => c.trim());
        // | # | Player | ... -> cells[1]=#, cells[2]=name
        if (cells[1] && cells[2]) names.push({ full: cells[2], number: cells[1] });
      }
    }
  }
  return names;
}

function lastWord(s) {
  return s.trim().split(/\s+/).slice(-1)[0].toLowerCase();
}

function matchFullName(shortName, rosterNames) {
  // shortName is like "M Masters" or "JC Smith Jones"
  if (!shortName) return null;
  const tokens = shortName.trim().split(/\s+/);
  const last = tokens.slice(-1)[0].toLowerCase();
  const firstInit = tokens[0].replace(/\W/g, '').slice(0, 1).toLowerCase();
  // exact last-name match preferred
  const candidates = rosterNames.filter(r => lastWord(r.full) === last);
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1 && firstInit) {
    const narrow = candidates.filter(r => r.full.trim().slice(0, 1).toLowerCase() === firstInit);
    if (narrow.length === 1) return narrow[0];
  }
  return null;
}

async function scrapeTeam(team) {
  const stUrl = urlFor(team.teamId, 'st', 'pts');
  const btUrl = urlFor(team.teamId, 'bt', 'treb');
  const [stHtml, btHtml] = await Promise.all([fetchHtml(stUrl), fetchHtml(btUrl)]);
  const stRows = extractRows(stHtml);
  const btRows = extractRows(btHtml);
  const shooting = parseShooting(stRows);
  const ball = parseBallControl(btRows);

  // Merge all unique names
  const names = new Set([...Object.keys(shooting), ...Object.keys(ball)]);
  const roster = loadRosterFullNames(team.slug);

  const players = [];
  for (const name of names) {
    const s = shooting[name] || {};
    const b = ball[name] || {};
    const gp = Math.max(s.gp || 0, b.gp || 0);
    const gs = Math.max(s.gs || 0, b.gs || 0);
    const min = Math.max(s.min || 0, b.min || 0);
    const pts = s.pts || 0;
    const reb = b.reb || 0;
    const ast = b.ast || 0;
    const stl = b.stl || 0;
    const to = b.to || 0;
    const blk = b.blk || 0;
    const matched = matchFullName(name, roster);
    const dnp = gp === 0;
    players.push({
      name,
      fullName: matched ? matched.full : null,
      jersey: matched && matched.number ? matched.number : null,
      gp, gs, min,
      dnp,
      ppg: dnp ? null : round1(pts / gp),
      mpg: dnp ? null : round1(min / gp),
      rpg: dnp ? null : round1(reb / gp),
      apg: dnp ? null : round1(ast / gp),
      spg: dnp ? null : round1(stl / gp),
      bpg: dnp ? null : round1(blk / gp),
      topg: dnp ? null : round1(to / gp),
      fgPct: s.fgPct,
      threePtPct: (s.tpa && s.tpa > 0) ? s.tpPct : null,
      threePtAtt: s.tpa || 0,
      ftPct: s.ftPct,
      totals: {
        fgm: s.fgm || 0, fga: s.fga || 0,
        '3pm': s.tpm || 0, '3pa': s.tpa || 0,
        ftm: s.ftm || 0, fta: s.fta || 0,
        pts: pts,
        oreb: b.oreb || 0, dreb: b.dreb || 0, reb,
        ast, to, stl, blk,
        pf: b.pf || 0,
      },
    });
  }
  // Sort by ppg desc (DNPs to bottom)
  players.sort((a, b) => {
    const ap = a.ppg == null ? -1 : a.ppg;
    const bp = b.ppg == null ? -1 : b.ppg;
    return bp - ap;
  });

  return {
    slug: team.slug,
    teamCode: team.code,
    teamId: team.teamId,
    season: '2025-26',
    source: { shooting: stUrl, ballControl: btUrl },
    fetchedAt: new Date().toISOString(),
    players,
  };
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let totalPlayers = 0;
  const missing = [];
  const summary = [];
  for (const team of TEAMS) {
    try {
      const data = await scrapeTeam(team);
      const outPath = path.join(OUT_DIR, `${team.slug}-stats.json`);
      fs.writeFileSync(outPath, JSON.stringify(data, null, 2));
      totalPlayers += data.players.length;
      summary.push(`${team.slug.padEnd(26)}  ${String(data.players.length).padStart(3)} players`);
      if (data.players.length === 0) missing.push(team.slug);
    } catch (e) {
      console.error('FAILED', team.slug, e.message);
      missing.push(team.slug + ' (' + e.message + ')');
    }
  }
  console.log(summary.join('\n'));
  console.log('---');
  console.log(`Teams scraped: ${TEAMS.length - missing.length}/${TEAMS.length}`);
  console.log(`Total players: ${totalPlayers}`);
  if (missing.length) console.log('Missing/empty:', missing.join(', '));
})();
