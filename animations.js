// Animated SVG play diagrams. Each entry returns an inline <svg> string.
// Court conventions (viewBox 500 360):
//   Hoop center (250, 345). Baseline y=360. FT line y=220. Lane x=200..300.
//   Three-point arc approximated. Players are red discs, ball is white.
//   Animated arrows draw progressively, hold, then reset on a 9s loop.

const COURT = `
<rect width="500" height="360" fill="#0e1115" rx="8"/>
<g fill="none" stroke="#3a3d42" stroke-width="2">
  <path d="M70 360 L70 290 A180 180 0 0 1 430 290 L430 360"/>
  <rect x="200" y="220" width="100" height="140"/>
  <path d="M200 220 A50 50 0 0 1 300 220"/>
  <circle cx="250" cy="345" r="9" stroke="#C8102E" stroke-width="2.5"/>
</g>
`;

// Helper: a player dot at (x, y) with label
function dot(x, y, label, fill = '#C8102E') {
  return `<g><circle cx="${x}" cy="${y}" r="13" fill="${fill}" stroke="#fff" stroke-width="1.5"/><text x="${x}" y="${y + 4}" text-anchor="middle" fill="#fff" font-size="12" font-weight="700" font-family="-apple-system,sans-serif">${label}</text></g>`;
}

// Defender at (x, y) — hollow square
function def(x, y, label) {
  return `<g><rect x="${x - 12}" y="${y - 12}" width="24" height="24" fill="none" stroke="#9aa0a6" stroke-width="2"/><text x="${x}" y="${y + 4}" text-anchor="middle" fill="#9aa0a6" font-size="11" font-weight="700" font-family="-apple-system,sans-serif">${label}</text></g>`;
}

// Animated arrow path. type: 'pass' (sky-blue dashed), 'cut' (white solid), 'screen' (red T at end), 'dribble' (zigzag).
// `begin` is the start time of the draw within the loop. dur is draw duration. dash arc length must be set high enough.
function arrow(d, color, dashLen, begin, dur, opts = {}) {
  const width = opts.width || 3;
  const dasharray = opts.dasharray || '';
  const head = opts.head !== false;
  const headId = opts.headId || `head-${Math.random().toString(36).slice(2, 8)}`;
  // Two-stage animation: stroke-dashoffset 0->len->len (drawn, then held), then reset by repeating.
  return `
${head ? `<defs><marker id="${headId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="${color}"/></marker></defs>` : ''}
<path d="${d}" stroke="${color}" stroke-width="${width}" fill="none" stroke-linecap="round" stroke-linejoin="round" ${dasharray ? `stroke-dasharray="${dasharray}"` : ''} ${head ? `marker-end="url(#${headId})"` : ''}>
  <animate attributeName="stroke-dasharray" values="0,${dashLen};${dashLen},0;${dashLen},0;0,${dashLen}" keyTimes="0;${(begin / 9 + dur / 9).toFixed(3)};0.92;1" dur="9s" repeatCount="indefinite"/>
  <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;${(begin / 9).toFixed(3)};0.92;1" dur="9s" repeatCount="indefinite"/>
</path>`;
}

// A "screen" mark: small bar perpendicular to the arrow direction at the end.
function screenBar(x, y, angleDeg, color = '#C8102E') {
  return `<line x1="${x - 10}" y1="${y}" x2="${x + 10}" y2="${y}" stroke="${color}" stroke-width="3" transform="rotate(${angleDeg} ${x} ${y})">
    <animate attributeName="opacity" values="0;0;1;1;0" keyTimes="0;0.2;0.3;0.92;1" dur="9s" repeatCount="indefinite"/>
  </line>`;
}

// Frame caption (top of svg)
function caption(text) {
  return `<text x="250" y="24" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="700" letter-spacing="1" font-family="-apple-system,sans-serif" text-transform="uppercase">${text}</text>`;
}

const PASS = '#7CC4FF';   // sky-blue dashed = pass / DHO
const CUT = '#fff';        // white = off-ball cut
const DRIB = '#42a5f5';    // blue = dribble
const SCREEN_C = '#FF6B6B'; // red-orange = screen action

function wrap(title, inner, w = 500, h = 360) {
  return `<figure class="anim-court"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${title}">${COURT}${caption(title)}${inner}</svg><figcaption>${title}</figcaption></figure>`;
}

// =====================================================
// 1. BASE ZOOM
// =====================================================
const ANIMS = {};

ANIMS['zoom-base'] = wrap('Zoom (base) — pin-down into DHO',
  // Static initial positions
  dot(250, 100, 'P') +     // PG with ball, top
  dot(220, 230, '5') +     // big at FT elbow
  dot(370, 130, '4') +     // popping big slot
  dot(95,  330, 'C') +     // shooter, corner
  dot(420, 330, 'W') +     // weakside shooter, corner
  // 1. 5 sets pin-down (red short bar mark near corner block)
  arrow('M220 230 L150 305', SCREEN_C, 200, 0.3, 1.2) +
  screenBar(150, 305, 60) +
  // 2. C sprints up off the screen toward slot
  arrow('M95 330 Q140 250 230 175', CUT, 260, 1.2, 1.4) +
  // 3. P dribbles toward C for DHO
  arrow('M250 100 L240 165', DRIB, 90, 2.2, 0.8, { dasharray: '4 4' }) +
  // 4. DHO pass to C
  arrow('M240 165 L210 175', PASS, 60, 2.8, 0.4, { dasharray: '5 4' }) +
  // 5. C drives to rim
  arrow('M210 175 Q240 260 250 325', DRIB, 200, 3.2, 1.4, { dasharray: '4 4' }) +
  // 6. 5 rolls
  arrow('M150 305 Q200 320 245 335', CUT, 130, 3.2, 1.2)
);

// =====================================================
// 2. ZOOM SLIP (top-lock counter)
// =====================================================
ANIMS['zoom-slip'] = wrap('Zoom Slip — defender top-locks, big slips to rim',
  dot(250, 100, 'P') +
  dot(220, 230, '5') +
  dot(370, 130, '4') +
  dot(95, 330, 'C') +
  dot(420, 330, 'W') +
  // Defender on C top-locks (over the screen)
  def(140, 280, 'x') +
  // 1. C cuts up but defender top-locks
  arrow('M95 330 Q120 270 145 250', CUT, 140, 0.4, 1.0) +
  // 2. 5 reads the top-lock and slips toward rim instead of screening
  arrow('M220 230 Q235 280 245 330', CUT, 160, 1.4, 1.4) +
  // 3. P delivers pocket bounce pass
  arrow('M250 100 Q255 200 250 320', PASS, 250, 2.6, 1.0, { dasharray: '5 4' }) +
  // 4. 4 lifts to slot for high-low rescue if help collapses
  arrow('M370 130 L295 130', CUT, 80, 2.8, 0.9)
);

// =====================================================
// 3. ZOOM INTO SPAIN
// =====================================================
ANIMS['zoom-spain'] = wrap('Zoom into Spain — back-screen the dropping big',
  dot(250, 100, 'P') +
  dot(220, 230, '5') +
  dot(370, 130, '4') +
  dot(95, 330, 'C') +
  dot(420, 330, 'W') +
  // Step 1: 5 sets ball-screen for P
  arrow('M220 230 L240 130', SCREEN_C, 110, 0.3, 1.0) +
  screenBar(240, 130, 90) +
  // Step 2: P dribbles off the screen
  arrow('M250 100 Q200 130 170 180', DRIB, 130, 1.4, 1.0, { dasharray: '4 4' }) +
  // Step 3: 4 sprints in to back-screen the dropping big defender
  arrow('M370 130 L260 175', SCREEN_C, 130, 1.6, 1.0) +
  screenBar(260, 175, 30) +
  // Step 4: 5 rolls clean to rim because dropping big got back-screened
  arrow('M240 130 Q230 220 245 320', CUT, 220, 2.8, 1.4) +
  // Step 5: 4 pops to top of key after the back-screen
  arrow('M260 175 L260 110', CUT, 70, 2.8, 1.0) +
  // Step 6: P kicks to 4 popping for three
  arrow('M170 180 L255 115', PASS, 120, 4.0, 0.9, { dasharray: '5 4' })
);

// =====================================================
// 4. ZOOM FLARE (vs hard hedge)
// =====================================================
ANIMS['zoom-flare'] = wrap('Zoom Flare — hard hedge, big flares to slot',
  dot(250, 100, 'P') +
  dot(220, 230, '5') +
  dot(370, 130, '4') +
  dot(95, 330, 'C') +
  dot(420, 330, 'W') +
  def(240, 105, 'x4') +
  // 1. P uses ball-screen, defense hard hedges
  arrow('M250 100 Q210 110 195 170', DRIB, 110, 0.4, 1.0, { dasharray: '4 4' }) +
  // 2. 5 short-rolls to elbow (escaping the blitz)
  arrow('M220 230 L245 200', CUT, 50, 1.0, 0.7) +
  // 3. P pockets to 5 on short roll
  arrow('M195 170 L240 200', PASS, 60, 1.4, 0.5, { dasharray: '5 4' }) +
  // 4. 4 lifts to slot opposite for skip
  arrow('M370 130 L305 130', CUT, 70, 1.6, 0.8) +
  // 5. 5 reads 4-on-3 and skips to 4 in slot for three
  arrow('M245 200 L300 135', PASS, 90, 2.6, 0.7, { dasharray: '5 4' }) +
  // 6. W lifts from corner into kick-out lane
  arrow('M420 330 L420 250', CUT, 90, 2.6, 0.9) +
  // 7. C lifts from corner too
  arrow('M95 330 L95 250', CUT, 90, 2.6, 0.9)
);

// =====================================================
// 5. ZOOM TWIST (screener and cutter swap)
// =====================================================
ANIMS['zoom-twist'] = wrap('Twist — bigs swap roles, attack pre-switch',
  dot(250, 100, 'P') +
  dot(220, 230, '5') +
  dot(370, 130, '4') +
  dot(95, 330, 'C') +
  dot(420, 330, 'W') +
  // 1. Original look: 4 starts to set pin-down, defense pre-switches
  arrow('M370 130 L300 230', CUT, 140, 0.3, 1.0) +
  // 2. Bigs SWAP: 5 cuts up like a shooter
  arrow('M220 230 L240 145', CUT, 90, 1.3, 1.0) +
  // 3. 4 stays as the new screener and DHO partner at the elbow
  arrow('M300 230 L260 220', SCREEN_C, 50, 1.8, 0.7) +
  screenBar(260, 220, 0) +
  // 4. P dribbles to meet 5 (now coming off the swap)
  arrow('M250 100 L240 145', DRIB, 60, 2.5, 0.6, { dasharray: '4 4' }) +
  // 5. DHO to 5 — big handles, small finishes
  arrow('M240 145 Q220 190 250 320', DRIB, 220, 3.1, 1.4, { dasharray: '4 4' }) +
  // 6. C lifts from corner to space
  arrow('M95 330 L95 230', CUT, 100, 3.2, 0.9)
);

// =====================================================
// 6. ZOOM + HIGH BALL-SCREEN (vs drop)
// =====================================================
ANIMS['zoom-high-bs'] = wrap('Zoom + High Ball-Screen — pull-up vs drop',
  dot(250, 100, 'P') +
  dot(220, 230, '5') +
  dot(370, 130, '4') +
  dot(95, 330, 'C') +
  dot(420, 330, 'W') +
  def(220, 270, 'x5') +
  // 1. 5 sets pin-down for C (zoom entry)
  arrow('M220 230 L150 290', SCREEN_C, 100, 0.3, 1.0) +
  screenBar(150, 290, 50) +
  // 2. C sprints up
  arrow('M95 330 Q140 240 200 175', CUT, 230, 1.0, 1.2) +
  // 3. 5 stays for a TRUE ball-screen (instead of DHO)
  arrow('M150 290 L225 130', SCREEN_C, 180, 1.8, 1.0) +
  screenBar(225, 130, 80) +
  // 4. P pass to C
  arrow('M250 100 L210 165', PASS, 80, 2.4, 0.6, { dasharray: '5 4' }) +
  // 5. C uses the ball-screen, pull-up at the elbow vs drop
  arrow('M210 165 Q240 170 245 200', DRIB, 80, 3.0, 0.8, { dasharray: '4 4' }) +
  // 6. 5 rolls or 4 pops to slot
  arrow('M225 130 Q230 200 245 290', CUT, 180, 3.0, 1.0) +
  arrow('M370 130 L300 130', CUT, 70, 3.2, 0.7)
);

// =====================================================
// 7. ZOOM INTO STAGGER
// =====================================================
ANIMS['zoom-stagger'] = wrap('Zoom into Stagger — two screens for the cutter',
  dot(250, 100, 'P') +
  dot(220, 230, '5') +
  dot(370, 130, '4') +
  dot(95, 330, 'C') +
  dot(420, 330, 'W') +
  // First screen by 5
  arrow('M220 230 L160 280', SCREEN_C, 90, 0.3, 0.9) +
  screenBar(160, 280, 50) +
  // Second screen by 4
  arrow('M370 130 L210 200', SCREEN_C, 200, 0.5, 1.1) +
  screenBar(210, 200, 30) +
  // C runs the stagger
  arrow('M95 330 Q145 270 175 230 Q200 200 240 175', CUT, 290, 1.5, 1.6) +
  // 4 hands off after the stagger
  arrow('M210 200 L240 175', PASS, 50, 3.0, 0.5, { dasharray: '5 4' }) +
  // C drives off DHO
  arrow('M240 175 Q250 240 250 320', DRIB, 160, 3.4, 1.2, { dasharray: '4 4' })
);

// =====================================================
// 8. HIGH-LOW AFTER ZOOM
// =====================================================
ANIMS['zoom-highlow'] = wrap('High-Low after Zoom — top-lock, slip to rim, hi-lo rescue',
  dot(250, 100, 'P') +
  dot(220, 230, '5') +
  dot(370, 130, '4') +
  dot(95, 330, 'C') +
  dot(420, 330, 'W') +
  def(140, 270, 'xC') +
  // 1. C cuts up but gets top-locked (chase action dies)
  arrow('M95 330 Q115 285 145 245', CUT, 140, 0.3, 1.0) +
  // 2. 5 (DHO partner) slips toward rim
  arrow('M220 230 Q235 280 245 325', CUT, 160, 1.3, 1.2) +
  // 3. 4 (chase-screening big) flashes to high post / elbow
  arrow('M370 130 L290 220', CUT, 130, 1.4, 1.0) +
  // 4. P passes to 4 at high post
  arrow('M250 100 L290 215', PASS, 130, 2.6, 0.7, { dasharray: '5 4' }) +
  // 5. 4 throws hi-lo down to 5 sealing
  arrow('M290 220 L250 320', PASS, 110, 3.4, 0.7, { dasharray: '5 4' })
);

// =====================================================
// DALEY OFFENSE — SAIT-original system
// =====================================================

// 1. Alignment — 3-out 2-in, both bigs at the elbows
ANIMS['daley-align'] = wrap('The Daley — 3-out 2-in alignment',
  dot(250, 95, 'P') +
  dot(220, 220, '4') +
  dot(280, 220, '5') +
  dot(85, 335, 'C1') +
  dot(415, 335, 'C2') +
  // Subtle "presence" pulse (no real arrows — this is the static start)
  `<text x="250" y="345" text-anchor="middle" fill="#9aa0a6" font-size="11" font-style="italic" font-family="-apple-system,sans-serif">Both bigs at the elbows. Patient. No dribble until reversal.</text>`
);

// 2. The Daley Pivot — signature action on every reversal
ANIMS['daley-pivot'] = wrap('The Daley Pivot — back-screen on reversal, flash to elbow',
  dot(150, 130, 'P') +    // PG already reversed to the left side (post-reversal start)
  dot(220, 220, '4') +    // weakside big at right elbow (will flash)
  dot(280, 220, '5') +    // strongside big at left elbow (will back-screen)
  dot(85, 335, 'C1') +
  dot(415, 335, 'C2') +
  // 1. Reversal pass already done — show wing-to-PG-to-new-wing arrow as a quick aerial reversal
  arrow('M150 130 L380 130', PASS, 250, 0.2, 1.0, { dasharray: '5 4' }) +
  // 2. 5 (strong-side, where ball just left) sets back-screen on 4's defender (we draw the screen line going up-right toward where 4's man would be)
  arrow('M280 220 L255 195', SCREEN_C, 40, 1.2, 0.5) +
  screenBar(255, 195, 45) +
  // 3. 4 flashes hard to NEW ball-side elbow (right side), gets the ball
  arrow('M220 220 L295 165', CUT, 100, 1.5, 1.0) +
  // 4. Ball passes from new wing to flashing 4 at elbow (hi-lo entry)
  arrow('M380 130 L300 165', PASS, 90, 2.7, 0.6, { dasharray: '5 4' }) +
  // 5. 5 seals on the block after back-screen
  arrow('M280 220 Q265 280 260 325', CUT, 130, 1.7, 1.4) +
  // 6. Hi-lo from 4 (elbow) down to 5 (sealing on block)
  arrow('M300 170 L265 320', PASS, 160, 3.6, 0.7, { dasharray: '5 4' })
);

// 3. Echo — when the elbow catch is denied, slip into DHO into Spain
ANIMS['daley-echo'] = wrap('Echo — elbow denied, DHO into Spain',
  dot(380, 130, 'W') +       // wing on right (the one with the ball after reversal)
  dot(220, 220, '4') +
  dot(280, 220, '5') +
  dot(85, 335, 'C1') +
  dot(415, 335, 'C2') +
  def(280, 175, 'x4') +      // 4's defender top-locks the flash to elbow
  // 1. 4 starts to flash to elbow but defender top-locks
  arrow('M220 220 L260 180', CUT, 60, 0.2, 0.7) +
  // 2. 4 reads the top-lock, slips OUT toward wing for DHO instead
  arrow('M260 180 Q300 165 350 145', CUT, 120, 1.0, 1.0) +
  // 3. Wing meets 4 for DHO
  arrow('M380 130 L355 145', DRIB, 30, 2.0, 0.4, { dasharray: '4 4' }) +
  // 4. DHO — wing comes off, attacks downhill
  arrow('M355 145 Q330 160 295 175', DRIB, 80, 2.4, 0.7, { dasharray: '4 4' }) +
  // 5. 5 sets back-screen on the dropping defender (Spain element grows out of echo)
  arrow('M280 220 L290 165', SCREEN_C, 60, 2.5, 0.6) +
  screenBar(290, 165, 75) +
  // 6. 4 (the original screener, now as Spain back-screener) pops to top
  arrow('M290 165 L290 105', CUT, 60, 3.2, 0.8) +
  // 7. Wing kicks to 4 popping for three
  arrow('M295 175 L290 110', PASS, 70, 4.0, 0.6, { dasharray: '5 4' })
);

// 4. Twins — both bigs stagger on a skip pass to the corner
ANIMS['daley-twins'] = wrap('Twins — both bigs stagger on the skip',
  dot(380, 130, 'W') +       // wing with ball, right side
  dot(220, 220, '4') +
  dot(280, 220, '5') +
  dot(85, 335, 'C1') +       // weakside corner — receiving the skip
  dot(415, 335, 'C2') +
  // 1. Skip pass from wing to weakside corner
  arrow('M380 130 L100 320', PASS, 350, 0.3, 1.2, { dasharray: '5 4' }) +
  // 2. As soon as skip leaves, 5 sprints to set FIRST stagger screen
  arrow('M280 220 Q220 240 165 270', CUT, 160, 1.4, 1.0) +
  screenBar(165, 270, 55) +
  // 3. 4 sprints to set SECOND stagger screen above 5
  arrow('M220 220 L185 230', CUT, 50, 1.4, 0.7) +
  screenBar(185, 230, 50) +
  // 4. C1 catches and runs UP through the stagger toward the wing
  arrow('M85 335 Q140 290 190 230 Q220 200 250 175', CUT, 250, 2.2, 1.4) +
  // 5. C1 catches at the wing with momentum, attack closeout (dribble line to rim)
  arrow('M250 175 Q260 250 255 320', DRIB, 160, 3.6, 1.1, { dasharray: '4 4' })
);

// 5. Hammer Flip — back-screener flips to set hammer on weakside corner
ANIMS['daley-hammer-flip'] = wrap('Hammer Flip — flip the back-screen to a weakside hammer',
  dot(380, 130, 'W') +      // wing has ball after reversal (right side, ball-side)
  dot(220, 220, '4') +      // weakside big — will flash, becoming the driver
  dot(280, 220, '5') +      // strongside big — will FAKE back-screen and FLIP to weakside hammer
  dot(85, 335, 'C1') +      // weakside corner — will lift to wing for the three
  dot(415, 335, 'C2') +
  def(265, 195, 'x4') +     // 4's defender cheating under (the read trigger)
  // 1. 4 still flashes to elbow as usual
  arrow('M220 220 L290 170', CUT, 90, 0.3, 0.9) +
  // 2. Ball goes to 4 at elbow
  arrow('M380 130 L295 170', PASS, 100, 1.2, 0.6, { dasharray: '5 4' }) +
  // 3. 5 reads x4 cheating under, FAKES back-screen and FLIPS to weakside (hammer angle)
  arrow('M280 220 Q210 280 130 290', CUT, 230, 1.4, 1.4) +
  screenBar(130, 290, 70) +
  // 4. 4 attacks downhill from elbow toward rim (drawing help)
  arrow('M295 170 Q270 240 250 320', DRIB, 180, 2.6, 1.2, { dasharray: '4 4' }) +
  // 5. C1 lifts off the hammer screen to the weak-side wing
  arrow('M85 335 Q105 290 110 230', CUT, 110, 3.0, 1.0) +
  // 6. Kick from 4 (driver) to lifted C1 for three
  arrow('M250 320 L115 235', PASS, 170, 4.2, 0.7, { dasharray: '5 4' })
);

module.exports = { ANIMS };

