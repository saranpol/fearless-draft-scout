// Role inference. GRID does not label lanes, and its player order is not a role
// order (only ~72% of player-games sit in the player's usual slot). We infer:
//   JNG = most jungle monsters killed; SUP = support quest item (else fewest lane minions);
//   TOP / MID / BOT = the assignment of the remaining three that best fits
//   (a) each player's usual role and (b) each champion's usual role, iterated
//   from a small seed list of well-known lane champions (EM-style).

import type { GamePlayer, Role, Series } from './types.ts';

type Lane = 'TOP' | 'MID' | 'BOT';
const LANES: Lane[] = ['TOP', 'MID', 'BOT'];

const SEED: Record<Lane, string[]> = {
  TOP: ['Aatrox', 'Ambessa', 'Camille', 'Darius', 'Dr. Mundo', 'Fiora', 'Gangplank', 'Garen', 'Gnar', 'Gwen', 'Irelia', 'Jax', 'Jayce', "K'Sante", 'Kennen', 'Kled', 'Malphite', 'Mordekaiser', 'Ornn', 'Poppy', 'Renekton', 'Riven', 'Rumble', 'Shen', 'Sion', 'Urgot', 'Volibear', 'Yorick'],
  MID: ['Ahri', 'Akali', 'Anivia', 'Annie', 'Aurelion Sol', 'Aurora', 'Azir', 'Cassiopeia', 'Galio', 'Hwei', 'Kassadin', 'Katarina', 'LeBlanc', 'Lissandra', 'Mel', 'Orianna', 'Ryze', 'Sylas', 'Syndra', 'Taliyah', 'Twisted Fate', 'Veigar', 'Vex', 'Viktor', 'Yasuo', 'Zed', 'Zoe'],
  BOT: ['Aphelios', 'Ashe', 'Caitlyn', 'Corki', 'Draven', 'Ezreal', 'Jhin', 'Jinx', "Kai'Sa", 'Kalista', "Kog'Maw", 'Lucian', 'Miss Fortune', 'Nilah', 'Samira', 'Sivir', 'Smolder', 'Tristana', 'Twitch', 'Varus', 'Vayne', 'Xayah', 'Yunara', 'Zeri'],
};

const PERMS: Lane[][] = [
  ['TOP', 'MID', 'BOT'], ['TOP', 'BOT', 'MID'], ['MID', 'TOP', 'BOT'],
  ['MID', 'BOT', 'TOP'], ['BOT', 'TOP', 'MID'], ['BOT', 'MID', 'TOP'],
];

type Dist = Record<Lane, number>;
const zero = (): Dist => ({ TOP: 0, MID: 0, BOT: 0 });

/** Split a team's five players into jungle, support and the three lane players. */
export function splitJungleSupport(players: GamePlayer[]): { jng: GamePlayer; sup: GamePlayer; lanes: GamePlayer[] } | null {
  if (players.length !== 5 || players.some((p) => !p.sig)) return null;
  const jng = [...players].sort((a, b) => b.sig!.jcs - a.sig!.jcs)[0];
  const rest = players.filter((p) => p !== jng);
  const withItem = rest.filter((p) => p.sig!.sup);
  const sup = withItem.length === 1 ? withItem[0] : [...(withItem.length ? withItem : rest)].sort((a, b) => a.sig!.cs - b.sig!.cs)[0];
  return { jng, sup, lanes: rest.filter((p) => p !== sup) };
}

export interface RoleReport {
  teamGames: number;
  /** Share of player-games in which the player is in their most common role (higher = more consistent). */
  playerConsistency: number;
  unresolved: number;
}

/** Assign `role` on every player in place. Returns a consistency report. */
export function assignRoles(series: Series[], iterations = 6): RoleReport {
  const units: { lanes: GamePlayer[] }[] = [];
  let unresolved = 0;
  for (const s of series) for (const g of s.games) for (const t of g.teams) {
    const split = splitJungleSupport(t.players);
    if (!split) { unresolved++; continue; }
    split.jng.role = 'JNG';
    split.sup.role = 'SUP';
    units.push({ lanes: split.lanes });
  }

  const seedOf = new Map<string, Lane>();
  for (const lane of LANES) for (const c of SEED[lane]) seedOf.set(c, lane);
  let assign = new Map<GamePlayer, Lane>();

  for (let it = 0; it < iterations; it++) {
    const byPlayer = new Map<string, Dist>();
    const byChamp = new Map<string, Dist>();
    for (const [p, lane] of assign) {
      (byPlayer.get(p.playerId) ?? byPlayer.set(p.playerId, zero()).get(p.playerId)!)[lane]++;
      (byChamp.get(p.champ) ?? byChamp.set(p.champ, zero()).get(p.champ)!)[lane]++;
    }
    const logp = (d: Dist | undefined, lane: Lane, seed?: Lane) => {
      const c = { ...(d ?? zero()) };
      if (seed) c[seed] += 3;
      const tot = c.TOP + c.MID + c.BOT;
      return Math.log((c[lane] + 0.5) / (tot + 1.5));
    };
    const next = new Map<GamePlayer, Lane>();
    for (const u of units) {
      let best = PERMS[0], bestScore = -Infinity;
      for (const perm of PERMS) {
        let sc = 0;
        perm.forEach((lane, i) => {
          const p = u.lanes[i];
          sc += (it === 0 ? 0 : 2 * logp(byPlayer.get(p.playerId), lane)) + logp(byChamp.get(p.champ), lane, seedOf.get(p.champ));
        });
        if (sc > bestScore) { bestScore = sc; best = perm; }
      }
      best.forEach((lane, i) => next.set(u.lanes[i], lane));
    }
    assign = next;
  }
  for (const [p, lane] of assign) p.role = lane;

  // Consistency: player-games in the player's modal role.
  const counts = new Map<string, Map<Role, number>>();
  let total = 0;
  for (const s of series) for (const g of s.games) for (const t of g.teams) for (const p of t.players) {
    const m = counts.get(p.playerId) ?? new Map<Role, number>();
    m.set(p.role, (m.get(p.role) ?? 0) + 1);
    counts.set(p.playerId, m);
    total++;
  }
  let modal = 0;
  for (const m of counts.values()) modal += Math.max(...m.values());
  return { teamGames: units.length, playerConsistency: total ? modal / total : 0, unresolved };
}

/** Reorder each team's players TOP, JNG, MID, BOT, SUP for display. */
export function sortPlayersByRole(series: Series[]): void {
  const order: Record<Role, number> = { TOP: 0, JNG: 1, MID: 2, BOT: 3, SUP: 4 };
  for (const s of series) for (const g of s.games) for (const t of g.teams) t.players.sort((a, b) => order[a.role] - order[b.role]);
}
