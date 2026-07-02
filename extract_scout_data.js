// extract_scout_data.js
// One-time migration: parse acac-scout-2025-26.html → structured JSON per opponent
// Uses cheerio for DOM parsing

const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');

const HTML_PATH = path.join(__dirname, '..', 'hoops-coach', 'acac-scout-2025-26.html');
const OUT_DIR = path.join(__dirname, '..', 'hoops-coach', 'data', 'opponents');
const CONF_OUT = path.join(__dirname, '..', 'hoops-coach', 'data', 'acac-2025-26.json');

const html = fs.readFileSync(HTML_PATH, 'utf8');
const $ = cheerio.load(html);

function textOf(el) {
  return $(el).text().trim();
}

function extractNumber(text) {
  const m = text.match(/([\d.]+)/);
  return m ? parseFloat(m[1]) : null;
}

function extractRank(text) {
  // e.g. "(7th in ACAC)" or "(1st in ACAC)" or "(2nd best)"
  const m = text.match(/\((\d+)(?:st|nd|rd|th)\s+(?:in ACAC|best|most|worst)/i);
  return m ? parseInt(m[1]) : null;
}

function inferTags(data) {
  const tags = [];
  const allText = JSON.stringify(data).toLowerCase();
  
  if (allText.includes('zone')) tags.push('zone');
  if (allText.includes('press') || allText.includes('trap')) tags.push('press');
  if (allText.includes('pack-line') || allText.includes('packline')) tags.push('pack-line');
  if (allText.includes('switch')) tags.push('switch');
  if (allText.includes('fast') || allText.includes('up-tempo') || allText.includes('transition')) tags.push('fast-pace');
  if (allText.includes('grind') || allText.includes('slow') || allText.includes('methodical')) tags.push('slow-pace');
  if (allText.includes('physical') || allText.includes('chippy') || allText.includes('foul')) tags.push('physical');
  if (allText.includes('motion') || allText.includes('ball movement')) tags.push('motion');
  if (allText.includes('ball-screen') || allText.includes('pick-and-roll') || allText.includes('pnr')) tags.push('ball-screen');
  if (allText.includes('post') && allText.includes('entry')) tags.push('post-oriented');
  if (data.stats && data.stats.threePtAtt && data.stats.threePtAtt > 25) tags.push('high-volume-3pt');
  if (data.stats && data.stats.stlPg && data.stats.stlPg > 8) tags.push('turnover-forcing');
  if (data.stats && data.stats.orebPg && data.stats.orebPg > 10) tags.push('offensive-rebounding');
  
  return [...new Set(tags)];
}

function parseTeam(article) {
  const $a = $(article);
  const slug = $a.attr('id');
  
  // Meta
  const name = textOf($a.find('.team-banner h2'));
  const metaSpans = $a.find('.banner-meta span');
  let headCoach = null;
  let division = null;
  metaSpans.each((_, span) => {
    const t = textOf(span);
    if (t.startsWith('HC:')) headCoach = t.replace('HC:', '').trim();
    if (t.startsWith('Conf:')) division = t.replace('Conf:', '').replace('ACAC', '').trim();
  });
  if (headCoach === 'Not listed') headCoach = null;
  
  // Chips for roster confidence and film
  const chips = [];
  $a.find('.chip').each((_, c) => chips.push(textOf(c)));
  const rosterChip = chips.find(c => c.startsWith('roster:'));
  const rosterConfidence = rosterChip ? rosterChip.replace('roster: ', '') : 'unknown';
  const filmAvailable = !chips.some(c => c.includes('stats-inferred') || c.includes('no public film'));
  
  // --- ANALYTICAL TAB ---
  const analyticalPane = $a.find('[id$="-analytical"]');
  
  // Scouting nuggets
  const scoutingNuggets = [];
  const stats = { acacRank: {} };
  
  analyticalPane.find('.sec').each((_, sec) => {
    const heading = textOf($(sec).find('h3'));
    
    if (heading.includes('Scouting nuggets') || heading.includes('Tendencies')) {
      $(sec).find('li').each((_, li) => {
        const t = textOf(li);
        const strong = $(li).find('strong').first();
        const label = strong.length ? textOf(strong).replace(/:$/, '') : '';
        const detail = t.replace(textOf(strong), '').replace(/^[:\s]+/, '').trim();
        scoutingNuggets.push({ label, detail });
        
        // Extract stats from nuggets
        const ppgMatch = t.match(/([\d.]+)\s*ppg/);
        const fgMatch = t.match(/([\d.]+)%\s*FG\b/);
        const threePtPctMatch = t.match(/([\d.]+)%\s*3P/);
        const threeMadeMatch = t.match(/([\d.]+)\s*3PM\/game/);
        const threeAttMatch = t.match(/([\d.]+)\s*(?:3PA|attempts)\/game/);
        const ftMatch = t.match(/([\d.]+)%\s*FT\b/);
        const astMatch = t.match(/([\d.]+)\s*AST\/game/);
        const toMatch = t.match(/([\d.]+)\s*TO\/game/);
        const stlMatch = t.match(/([\d.]+)\s*(?:steals|STL)\/game/);
        const blkMatch = t.match(/([\d.]+)\s*BLK\/game/);
        const orebMatch = t.match(/([\d.]+)\s*(?:OR|OREB|offensive).*?\/game/i);
        const pfMatch = t.match(/([\d.]+)\s*PF\/game/);
        
        if (ppgMatch && !stats.ppg && !t.toLowerCase().includes('allowed')) stats.ppg = parseFloat(ppgMatch[1]);
        if (t.toLowerCase().includes('allowed') && ppgMatch) stats.oppPpg = parseFloat(ppgMatch[1]);
        if (fgMatch && !stats.fgPct) stats.fgPct = parseFloat(fgMatch[1]);
        if (threePtPctMatch && !stats.threePtPct) stats.threePtPct = parseFloat(threePtPctMatch[1]);
        if (threeMadeMatch) stats.threePtMade = parseFloat(threeMadeMatch[1]);
        if (threeAttMatch) stats.threePtAtt = parseFloat(threeAttMatch[1]);
        if (ftMatch && !stats.ftPct) stats.ftPct = parseFloat(ftMatch[1]);
        if (astMatch && !stats.astPg) stats.astPg = parseFloat(astMatch[1]);
        if (toMatch && !stats.toPg) stats.toPg = parseFloat(toMatch[1]);
        if (stlMatch && !stats.stlPg) stats.stlPg = parseFloat(stlMatch[1]);
        if (blkMatch && !stats.blkPg) stats.blkPg = parseFloat(blkMatch[1]);
        if (orebMatch && !stats.orebPg) stats.orebPg = parseFloat(orebMatch[1]);
        if (pfMatch && !stats.pfPg) stats.pfPg = parseFloat(pfMatch[1]);
        
        // Extract ACAC ranks
        const rankMatch = t.match(/\((\d+)(?:st|nd|rd|th)\s+(?:in ACAC|best|most|worst)/i);
        if (rankMatch) {
          const rank = parseInt(rankMatch[1]);
          if (t.includes('ppg') && !t.toLowerCase().includes('allowed')) stats.acacRank.ppg = rank;
          if (t.includes('ppg') && t.toLowerCase().includes('allowed')) stats.acacRank.oppPpg = rank;
          if (t.includes('FG') && !t.includes('3')) stats.acacRank.fgPct = rank;
          if (t.includes('3P') || t.includes('three')) stats.acacRank.threePt = rank;
          if (t.includes('FT')) stats.acacRank.ftPct = rank;
          if (t.includes('AST')) stats.acacRank.astPg = rank;
          if (t.includes('TO')) stats.acacRank.toPg = rank;
          if (t.includes('steal') || t.includes('STL')) stats.acacRank.stlPg = rank;
          if (t.includes('BLK')) stats.acacRank.blkPg = rank;
          if (t.includes('OREB') || t.includes('offensive reb')) stats.acacRank.orebPg = rank;
        }
      });
    }
  });
  
  // Tendencies (separate section if present)
  const tendencies = [];
  analyticalPane.find('.sec').each((_, sec) => {
    const heading = textOf($(sec).find('h3'));
    if (heading.includes('Tendencies')) {
      $(sec).find('li').each((_, li) => tendencies.push(textOf(li)));
    }
  });
  
  // Coach's take
  let coachTake = null;
  const coachSec = analyticalPane.find('.coach-take');
  if (coachSec.length) {
    coachTake = textOf(coachSec.find('p'));
  }
  
  // Key players from statistical roster snapshot
  const keyPlayers = [];
  analyticalPane.find('.tbl-wrap table').each((_, tbl) => {
    const headers = [];
    $(tbl).find('thead th').each((_, th) => headers.push(textOf(th).toLowerCase()));
    if (!headers.includes('player') && !headers.includes('name')) return;
    
    $(tbl).find('tbody tr').each((_, tr) => {
      const cells = [];
      $(tr).find('td').each((_, td) => cells.push(textOf(td)));
      if (cells.length < 3 || cells[1] === 'TBD' || !cells[1]) return;
      
      const player = {
        name: cells[1] || null,
        number: cells[0] || null,
        position: cells[2] || null,
        role: cells.length > 6 ? cells[6] : null,
        notes: cells.length > 7 ? cells[7] : null,
        stats: {}
      };
      
      // Try to extract stats from notes
      if (player.notes) {
        const ptsM = player.notes.match(/([\d,]+)\s*pts/);
        const fgM = player.notes.match(/([\d.]+)%\s*FG/);
        const tpM = player.notes.match(/([\d.]+)%\s*3P/);
        const ftM = player.notes.match(/([\d.]+)%\s*FT/);
        if (ptsM) player.stats.points = parseInt(ptsM[1].replace(',', ''));
        if (fgM) player.stats.fgPct = parseFloat(fgM[1]);
        if (tpM) player.stats.threePtPct = parseFloat(tpM[1]);
        if (ftM) player.stats.ftPct = parseFloat(ftM[1]);
      }
      
      keyPlayers.push(player);
    });
  });
  
  // --- SYSTEMS TAB ---
  const systemsPane = $a.find('[id$="-systems"]');
  const systems = { offense: {}, defense: {} };
  
  systemsPane.find('.sec').each((_, sec) => {
    const heading = textOf($(sec).find('h3')).toLowerCase();
    const items = [];
    $(sec).find('li').each((_, li) => items.push(textOf(li)));
    
    if (heading.includes('offensive')) {
      items.forEach(item => {
        if (item.includes('Primary set family:')) systems.offense.primarySetFamily = item.split(':').slice(1).join(':').trim();
        if (item.includes('Spacing model:')) systems.offense.spacingModel = item.split(':').slice(1).join(':').trim();
        if (item.includes('Pace:')) systems.offense.pace = item.split(':').slice(1).join(':').trim();
        if (item.includes('Go-to actions:')) systems.offense.goToActions = item.split(':').slice(1).join(':').trim().split(/[;,]/).map(s => s.trim()).filter(Boolean);
        if (item.includes('BLOB') || item.includes('SLOB') || item.includes('ATO')) systems.offense.blobSlobAto = item.split(':').slice(1).join(':').trim();
      });
    }
    if (heading.includes('defensive')) {
      items.forEach(item => {
        if (item.includes('Base:')) systems.defense.base = item.split(':').slice(1).join(':').trim();
        if (item.includes('Ball-screen')) systems.defense.ballScreenCoverage = item.split(':').slice(1).join(':').trim();
        if (item.includes('Post coverage:')) systems.defense.postCoverage = item.split(':').slice(1).join(':').trim();
        if (item.includes('Press') || item.includes('trap')) systems.defense.pressTrap = item.split(':').slice(1).join(':').trim();
      });
    }
  });
  
  // --- NARRATIVE TAB ---
  const narrativePane = $a.find('[id$="-narrative"]');
  let identity = null;
  let gamePlanKeys = null;
  
  narrativePane.find('.sec').each((_, sec) => {
    const heading = textOf($(sec).find('h3'));
    if (heading.includes('Identity')) {
      const bq = $(sec).find('blockquote p');
      if (bq.length) identity = textOf(bq);
    }
    if (heading.includes('Game-Plan Keys')) {
      identity; // already set
      gamePlanKeys = textOf($(sec).find('p'));
    }
  });
  
  // Narrative coach take (might be in analytical OR narrative pane)
  if (!coachTake) {
    narrativePane.find('.coach-take p').each((_, p) => {
      if (!coachTake) coachTake = textOf(p);
    });
  }
  
  // --- MATCHUP HISTORY ---
  const matchupHistory = [];
  narrativePane.find('.tbl-wrap table').each((_, tbl) => {
    const headers = [];
    $(tbl).find('thead th').each((_, th) => headers.push(textOf(th).toLowerCase()));
    if (!headers.includes('date')) return;
    
    $(tbl).find('tbody tr').each((_, tr) => {
      const cells = [];
      $(tr).find('td').each((_, td) => cells.push(textOf(td)));
      if (cells.length >= 3) {
        matchupHistory.push({
          date: cells[0],
          result: cells[1],
          score: cells[2],
          notes: cells[3] || null
        });
      }
    });
  });
  
  // --- ROSTER ---
  const roster = [];
  const rosterCollapse = $a.find('details.collapse').first();
  rosterCollapse.find('.tbl-wrap table').each((_, tbl) => {
    const headers = [];
    $(tbl).find('thead th').each((_, th) => headers.push(textOf(th).toLowerCase()));
    if (!headers.includes('name')) return;
    
    $(tbl).find('tbody tr').each((_, tr) => {
      const cells = [];
      $(tr).find('td').each((_, td) => cells.push(textOf(td)));
      if (cells.length >= 2 && cells[1]) {
        roster.push({
          number: cells[0] || null,
          name: cells[1],
          position: cells[2] || null,
          height: cells[3] || null,
          year: cells[4] || null,
          hometown: cells[5] || null,
          prior: cells[6] || null
        });
      }
    });
  });
  
  // Assistants from roster collapse
  const assistants = [];
  rosterCollapse.find('li').each((_, li) => {
    const t = textOf(li);
    if (t.startsWith('Assistants:') || t.startsWith('Assistant')) {
      const parts = t.replace(/^Assistants?:\s*/, '').split(',').map(s => s.trim()).filter(Boolean);
      assistants.push(...parts);
    }
  });
  
  // --- SOURCES ---
  const sources = [];
  $a.find('details.collapse').last().find('a').each((_, a) => {
    const href = $(a).attr('href');
    if (href) sources.push(href);
  });
  
  // --- BUILD OBJECT ---
  const opponent = {
    slug,
    name,
    season: '2025-26',
    lastUpdated: '2026-04-24',
    completeness: roster.length > 0 && scoutingNuggets.length > 0 ? 'full' : 'partial',
    meta: {
      headCoach,
      assistants: assistants.length > 0 ? assistants : [],
      division: division || 'UNKNOWN',
      rosterConfidence,
      filmAvailable,
      record: null // not consistently available in HTML
    },
    stats,
    scoutingNuggets,
    tendencies,
    systems,
    narrative: {
      identity,
      coachTake,
      gamePlanKeys
    },
    matchupHistory,
    keyPlayers,
    roster,
    sources,
    tags: [] // populated below
  };
  
  opponent.tags = inferTags(opponent);
  
  return opponent;
}

// --- MAIN ---
const articles = $('article.team-card');
const allTeams = [];

articles.each((_, article) => {
  const team = parseTeam(article);
  allTeams.push(team);
  
  // Write per-opponent JSON
  const outPath = path.join(OUT_DIR, `${team.slug}.json`);
  fs.writeFileSync(outPath, JSON.stringify(team, null, 2));
  console.log(`✅ ${team.name} → ${team.slug}.json (${team.scoutingNuggets.length} nuggets, ${team.roster.length} players, ${team.tags.join(', ')})`);
});

// Write conference-wide summary
const conference = {
  season: '2025-26',
  lastUpdated: new Date().toISOString().slice(0, 10),
  teamCount: allTeams.length,
  teams: allTeams.map(t => ({
    slug: t.slug,
    name: t.name,
    division: t.meta.division,
    headCoach: t.meta.headCoach,
    record: t.meta.record,
    completeness: t.completeness,
    filmAvailable: t.meta.filmAvailable,
    tags: t.tags,
    stats: t.stats
  })),
  statLeaders: {}
};

// Compute stat leaders
const statFields = ['ppg', 'fgPct', 'threePtPct', 'threePtMade', 'ftPct', 'astPg', 'stlPg', 'blkPg', 'orebPg'];
statFields.forEach(field => {
  const ranked = allTeams
    .filter(t => t.stats && t.stats[field] != null)
    .sort((a, b) => b.stats[field] - a.stats[field]);
  if (ranked.length > 0) {
    conference.statLeaders[field] = ranked.slice(0, 5).map(t => ({
      team: t.name,
      slug: t.slug,
      value: t.stats[field]
    }));
  }
});

// Defensive leaders (lower is better for oppPpg, toPg)
['oppPpg', 'toPg'].forEach(field => {
  const ranked = allTeams
    .filter(t => t.stats && t.stats[field] != null)
    .sort((a, b) => a.stats[field] - b.stats[field]);
  if (ranked.length > 0) {
    conference.statLeaders[field] = ranked.slice(0, 5).map(t => ({
      team: t.name,
      slug: t.slug,
      value: t.stats[field]
    }));
  }
});

fs.writeFileSync(CONF_OUT, JSON.stringify(conference, null, 2));
console.log(`\n📊 Conference summary → acac-2025-26.json (${allTeams.length} teams)`);
console.log('\n--- VALIDATION ---');

// Validate
let warnings = 0;
allTeams.forEach(t => {
  if (!t.stats.ppg) { console.log(`⚠️  ${t.name}: missing ppg`); warnings++; }
  if (!t.stats.fgPct) { console.log(`⚠️  ${t.name}: missing fgPct`); warnings++; }
  if (t.roster.length === 0) { console.log(`⚠️  ${t.name}: empty roster`); warnings++; }
  if (t.scoutingNuggets.length === 0) { console.log(`⚠️  ${t.name}: no scouting nuggets`); warnings++; }
  if (!t.narrative.coachTake) { console.log(`⚠️  ${t.name}: missing coach's take`); warnings++; }
  if (!t.narrative.identity) { console.log(`⚠️  ${t.name}: missing identity narrative`); warnings++; }
  if (t.keyPlayers.length === 0) { console.log(`⚠️  ${t.name}: no key players extracted`); warnings++; }
});
console.log(`\n${warnings === 0 ? '✅ All teams passed validation' : `⚠️  ${warnings} warnings`}`);
