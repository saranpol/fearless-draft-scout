import { describe, expect, it } from 'vitest';
import { assignRoles, sortPlayersByRole, splitJungleSupport } from '../src/core/roles.ts';
import type { Game, GamePlayer, Role, Series } from '../src/core/types.ts';

const P = (id: string, champ: string, cs: number, jcs: number, sup = false): GamePlayer => ({ playerId: id, name: id, role: 'TOP' as Role, champ, sig: { cs, jcs, sup } });

describe('splitJungleSupport', () => {
  it('jungle = most jungle monsters, support = support item', () => {
    const ps = [P('a', 'Azir', 300, 8), P('j', 'Vi', 30, 220), P('s', 'Rell', 40, 0, true), P('b', 'Varus', 320, 20), P('t', 'Gnar', 280, 4)];
    const r = splitJungleSupport(ps)!;
    expect(r.jng.playerId).toBe('j');
    expect(r.sup.playerId).toBe('s');
    expect(r.lanes.map((p) => p.playerId).sort()).toEqual(['a', 'b', 't']);
  });
  it('falls back to fewest lane minions without a support item', () => {
    const ps = [P('a', 'Azir', 300, 8), P('j', 'Vi', 30, 220), P('s', 'Rell', 25, 0), P('b', 'Varus', 320, 20), P('t', 'Gnar', 280, 4)];
    expect(splitJungleSupport(ps)!.sup.playerId).toBe('s');
  });
});

describe('assignRoles', () => {
  it('uses player identity to resolve flex champions (scrambled player order)', () => {
    const game = (n: number, mid: string, bot: string, top: string): Game => ({
      gameId: `g${n}`, seriesId: 's', number: n, patch: '', startedAt: '', durationSec: 0, draft: [], fpTeamId: null, draftComplete: true,
      teams: [{
        teamId: 'T', name: 'T', side: 'blue' as const, won: true, kills: 0, firsts: {},
        // order deliberately not role order
        players: [P('bot1', bot, 330, 10), P('sup1', 'Rell', 30, 0, true), P('mid1', mid, 300, 10), P('jg1', 'Vi', 20, 200), P('top1', top, 280, 5)],
      }, {
        teamId: 'U', name: 'U', side: 'red' as const, won: false, kills: 0, firsts: {},
        players: [P('top2', 'Gnar', 280, 5), P('jg2', 'Sejuani', 20, 200), P('mid2', 'Orianna', 300, 10), P('bot2', 'Ezreal', 330, 10), P('sup2', 'Nautilus', 30, 0, true)],
      }],
    });
    // Yone and Tristana are flex: mid1 plays Yone once in a game where nothing else is seeded.
    const series: Series[] = [{
      seriesId: 's', league: 'X', event: 'X - Y', stage: '', scheduled: '', format: '', bestOf: 3, valid: true, teamIds: ['T', 'U'],
      games: [game(1, 'Azir', 'Varus', 'Rumble'), game(2, 'Syndra', 'Jinx', 'Jax'), game(3, 'Yone', 'Tristana', 'Gragas'), game(4, 'Orianna', 'Kalista', 'Gwen')],
    }];
    const rep = assignRoles(series);
    sortPlayersByRole(series);
    const g3 = series[0].games[2].teams[0].players.map((p) => `${p.role}:${p.playerId}:${p.champ}`);
    expect(g3).toEqual(['TOP:top1:Gragas', 'JNG:jg1:Vi', 'MID:mid1:Yone', 'BOT:bot1:Tristana', 'SUP:sup1:Rell']);
    expect(rep.playerConsistency).toBe(1);
  });
});
