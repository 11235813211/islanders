import { geometry } from '../shared/bots/advanced/geometry';
import { TRAINED } from '../shared/bots/advanced/params';
import { thinkPlacement } from '../shared/bots/advanced/setup';
import { pips } from '../shared/bots/analysis';
import { getActivePlayerId, getView } from '../shared/engine';
import { settlementSites } from '../shared/engine/legal';
import type { GameRecord } from '../shared/replay';
import { type GameState, RESOURCES } from '../shared/types';
import { replayGame } from './replays';

/**
 * Why a seat of a saved game ended where it did: its starting spots, what it earned from rolls
 * and what the robber blocked, what it lost to discards and steals, how it traded, when it built,
 * and how many cards it sat on. Answers "why did that bot do so poorly?" for one game.
 */

interface SeatLine {
  start: string[];
  startPips: number;
  income: Record<string, number>;
  blocked: number;
  discarded: number;
  stolenFrom: number;
  stole: number;
  bankTrades: number;
  playerTrades: number;
  builds: string[];
  handAtEnd: number[];
  points: Record<number, number>;
  /** Open corners its roads reach, at each check turn. */
  spots: Record<number, number>;
}

const CHECK_TURNS = [15, 30, 45, 60];

/** A corner's dice pips and the resources it touches, e.g. "11:wheat/ore/sheep". */
function describeCorner(g: GameState, vertexId: string): { text: string; pips: number } {
  const vertex = g.board.vertices.find(v => v.id === vertexId)!;
  const hexes = vertex.hexIds.map(id => g.board.hexes.find(h => h.id === id)!);
  const land = hexes.filter(h => h.number);
  const total = land.reduce((sum, h) => sum + pips(h.number), 0);
  const parts = land.map(h => `${h.terrain}${h.number}`);
  return { text: `${total}p ${parts.join('/')}`, pips: total };
}

/** Cards a player holds (resources only). */
const handSize = (g: GameState, id: string) =>
  RESOURCES.reduce((n, r) => n + g.players.find(p => p.id === id)!.resources[r], 0);

/** Each player's own count of points (hidden victory point cards included). */
function truePoints(g: GameState, id: string): number {
  let n = 0;
  for (const b of Object.values(g.buildings)) if (b.playerId === id) n += b.kind === 'city' ? 2 : 1;
  if (g.longestRoadId === id) n += 2;
  if (g.largestArmyId === id) n += 2;
  n += g.players.find(p => p.id === id)!.development.filter(c => c.kind === 'victory-point').length;
  return n;
}

/** seat-study --file records.json --game i: one saved game, seat by seat. */
export function seatStudy(record: GameRecord): string {
  const lines = new Map<string, SeatLine>();
  const line = (id: string) => {
    if (!lines.has(id))
      lines.set(id, {
        start: [],
        startPips: 0,
        income: {},
        blocked: 0,
        discarded: 0,
        stolenFrom: 0,
        stole: 0,
        bankTrades: 0,
        playerTrades: 0,
        builds: [],
        handAtEnd: [],
        points: {},
        spots: {},
      });
    return lines.get(id)!;
  };
  const picks: string[] = [];
  let setupDone = false;
  let seen = -1;
  const final = replayGame(record, ({ before, after }) => {
    // Each starting settlement beside the best open corners at that moment, and the best with ore.
    const placed = Object.keys(after.buildings).find(id => !before.buildings[id]);
    if (!setupDone && placed) {
      const who = after.buildings[placed]!.playerId;
      const open = settlementSites(before, who, true)
        .map(id => ({ id, ...describeCorner(before, id) }))
        .sort((a, b) => b.pips - a.pips);
      const ore = open.find(c => c.text.includes('ore'));
      picks.push(
        `  ${who} took ${describeCorner(before, placed).text}; best open ${open
          .slice(0, 3)
          .map(c => c.text)
          .join(' | ')}; best with ore ${ore?.text ?? 'none'}`,
      );
    }
    if (!setupDone && !after.phase.startsWith('setup') && after.phase !== 'lobby') {
      setupDone = true;
      for (const [vertexId, b] of Object.entries(after.buildings)) {
        const corner = describeCorner(after, vertexId);
        line(b.playerId).start.push(corner.text);
        line(b.playerId).startPips += corner.pips;
      }
    }
    const was = getActivePlayerId(before);
    if (setupDone && was && after.turn !== before.turn) {
      line(was).handAtEnd.push(handSize(before, was));
      if (CHECK_TURNS.includes(after.turn))
        for (const p of after.players) {
          line(p.id).points[after.turn] = truePoints(after, p.id);
          line(p.id).spots[after.turn] = settlementSites(after, p.id, false).length;
        }
    }
    for (const entry of after.log) {
      if (entry.id <= seen || !entry.event) continue;
      const e = entry.event;
      if (e.kind === 'roll') {
        for (const [id, bag] of Object.entries(e.gains))
          for (const r of RESOURCES) if (bag[r]) line(id).income[r] = (line(id).income[r] ?? 0) + bag[r];
        // The robber's tile pays nobody: count what it held back from each owner on its number.
        const robbed = before.board.hexes.find(h => h.id === before.robber);
        if (robbed?.number === e.dice[0] + e.dice[1])
          for (const v of before.board.vertices.filter(v => v.hexIds.includes(robbed.id))) {
            const b = before.buildings[v.id];
            if (b) line(b.playerId).blocked += b.kind === 'city' ? 2 : 1;
          }
      } else if (e.kind === 'discard')
        line(e.playerId).discarded += Object.values(e.resources).reduce((a, b) => a + b, 0);
      else if (e.kind === 'steal') {
        line(e.victimId).stolenFrom++;
        line(e.thiefId).stole++;
      } else if (e.kind === 'bank-trade') line(e.playerId).bankTrades++;
      else if (e.kind === 'player-trade') {
        line(e.fromId).playerTrades++;
        line(e.toId).playerTrades++;
      } else if (e.kind === 'build' && after.turn > 0)
        line(e.playerId).builds.push(`${e.piece === 'development' ? 'dev' : e.piece[0]}${after.turn}`);
    }
    seen = after.log.at(-1)?.id ?? seen;
  });
  const out: string[] = [];
  for (const p of final.players) {
    const seat = record.seats[Number(p.id.slice(1))] ?? 'PERSON';
    const l = line(p.id);
    const income = RESOURCES.filter(r => l.income[r])
      .map(r => `${r.slice(0, 2)}${l.income[r]}`)
      .join(' ');
    const total = Object.values(l.income).reduce((a, b) => a + b, 0);
    const avgHand = l.handAtEnd.reduce((a, b) => a + b, 0) / Math.max(1, l.handAtEnd.length);
    out.push(
      `${p.id} ${seat} final ${truePoints(final, p.id)}  points@${CHECK_TURNS.map(t => l.points[t] ?? '-').join('/')}  reachable spots@${CHECK_TURNS.map(t => l.spots[t] ?? '-').join('/')}`,
      `  start ${l.startPips} pips: ${l.start.join(' | ')}`,
      `  income ${total} (${income})  blocked ${l.blocked}  discarded ${l.discarded}  stolen ${l.stolenFrom}  stole ${l.stole}`,
      `  trades bank ${l.bankTrades} players ${l.playerTrades}  hand at turn end avg ${avgHand.toFixed(1)} max ${Math.max(0, ...l.handAtEnd)}`,
      `  builds ${l.builds.join(' ')}`,
    );
  }
  return [...out, 'starting picks, in order:', ...picks].join('\n');
}

/**
 * setup-why --file f --game i: at each starting pick a bot made, the Advanced bot's best few
 * candidates with their draft score and forecast edge, beside what was taken.
 */
export function setupWhy(record: GameRecord): string {
  const out: string[] = [];
  replayGame(record, ({ before, after }) => {
    if (before.phase !== 'setup-settlement') return;
    const placed = Object.keys(after.buildings).find(id => !before.buildings[id]);
    if (!placed) return;
    const who = after.buildings[placed]!.playerId;
    if (!record.seats[Number(who.slice(1))]) return;
    const view = getView(before, who);
    let thought = thinkPlacement(view, TRAINED);
    for (let next = thought; next; next = thinkPlacement(view, TRAINED, next)) thought = next;
    const geo = geometry(view, TRAINED.knobs.trainSpot);
    out.push(`${who} took ${describeCorner(before, placed).text}`);
    thought?.picks.forEach((p, i) => {
      const edge = thought!.edges[i] ?? 0;
      const total = p.score + TRAINED.knobs.setupForecast * edge;
      out.push(
        `    ${describeCorner(before, geo.ids[p.corner]!).text.padEnd(34)} draft ${p.score.toFixed(1)}  edge ${edge.toFixed(2)}  total ${total.toFixed(1)}`,
      );
    });
  });
  return out.join('\n');
}

/** The board's dice pips per resource and the scarcity weight setup gives each (setup.ts `context`). */
export function boardScarcity(record: GameRecord): string {
  const g = replayGame({ ...record, steps: record.steps.slice(0, 1) });
  const geo = geometry(getView(g, g.players[0]!.id), TRAINED.knobs.trainSpot);
  const average = geo.boardPips.reduce((a, b) => a + b, 0) / 5;
  return ['wood', 'brick', 'sheep', 'wheat', 'ore']
    .map(
      (r, i) =>
        `${r} ${geo.boardPips[i]} pips, weight ${Math.min(2, Math.max(0.6, average / geo.boardPips[i]!)).toFixed(2)}`,
    )
    .join('\n');
}
