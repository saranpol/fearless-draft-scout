import { describe, expect, it } from 'vitest';
import { teamGames } from '../src/core/dataset.ts';
import { DEFAULT_RULES, DRAFT_ORDER, type DraftState } from '../src/core/fearless.ts';
import { champRoles, filledRoles, likelyOpponentPicks, mainRole, recommendBans, recommendPicks, winTrace, type RecContext } from '../src/core/recommend.ts';
import { buildInsights } from '../src/core/insights.ts';
import { trainWinModel } from '../src/core/winmodel.ts';
import { makeSeries } from './fixtures.ts';

// Opponent O: Rumble top in 8 of 10 games (wins 7 of those), loses otherwise.
const series = Array.from({ length: 10 }, (_, i) => {
  const top = i < 8 ? 'Rumble' : 'Gnar';
  const win = i < 7 || i === 9 ? 'O' : 'U';
  return makeSeries(`s${i}`, ['O', 'U'], [{
    fp: 'O', sp: 'U', picks: { O: [top, `OJ${i}`, `OM${i}`, `OB${i}`, `OS${i}`], U: ['Jax', 'Sejuani', 'Orianna', 'Ezreal', 'Nautilus'] }, winner: win,
  }], { date: `2026-02-${String(i + 1).padStart(2, '0')}T10:00:00Z` });
});

function ctx(actions: string[], played: RecContext['played'] = [], gameNumber = 1): RecContext {
  const draft: DraftState = { fpTeamId: 'U', spTeamId: 'O', actions: actions.map((champ, i) => ({ seq: i + 1, champ })) };
  return {
    rules: DEFAULT_RULES, gameNumber, played, draft, usTeamId: 'U', oppTeamId: 'O', usName: 'Us', oppName: 'Them',
    usViews: teamGames(series, 'U'), oppViews: teamGames(series, 'O'), blueTeamId: 'U',
    model: trainWinModel(series), roles: champRoles(series),
    champions: ['Rumble', 'Gnar', 'Vi', 'Azir', 'Varus', 'Rell', 'Jax', 'Sejuani', 'Orianna', 'Ezreal', 'Nautilus'],
  };
}

describe('recommendations', () => {
  it('roles: main role per champion, team-specific first', () => {
    expect(mainRole(champRoles(series), 'Rumble')).toBe('TOP');
  });
  it('recommends banning the opponent staple first, with reasons', () => {
    const bans = recommendBans(ctx([]));
    expect(bans[0].champ).toBe('Rumble');
    expect(bans[0].reasons[0]).toMatch(/8\/10 games/);
  });
  it('never recommends champions that are used this game or fearless-locked', () => {
    expect(recommendBans(ctx(['Rumble'])).map((b) => b.champ)).not.toContain('Rumble');
    const locked = recommendBans(ctx([], [{ number: 1, picks: [{ teamId: 'U', champ: 'Rumble' }] }], 2));
    expect(locked.map((b) => b.champ)).not.toContain('Rumble');
  });
  it('pick recommendations skip filled roles and report a model delta', () => {
    // 6 bans then U's first pick (FP P1): Jax (TOP).
    const c = ctx(['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'Jax']);
    expect(filledRoles(c, 'U').has('TOP')).toBe(true);
    const picks = recommendPicks(c, 20);
    expect(picks.some((p) => p.role === 'TOP')).toBe(false);
    expect(picks.every((p) => typeof p.winDelta === 'number')).toBe(true);
    expect(likelyOpponentPicks(c)[0].champ).toBe('Rumble');
  });
  it('win trace has one point per action plus the start', () => {
    const c = ctx(['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'Jax', 'Rumble']);
    const t = winTrace(c);
    expect(t).toHaveLength(9);
    expect(t[1].blueWin).toBe(t[0].blueWin); // a ban does not change the estimate
    expect(t[8].label).toBe(`${DRAFT_ORDER[7].label}: Rumble`);
  });
});

describe('insights', () => {
  it('every insight states numbers and a sample size', () => {
    const ins = buildInsights('Them', teamGames(series, 'O'));
    expect(ins.length).toBeGreaterThan(0);
    for (const i of ins) {
      expect(i.detail).toMatch(/\d+\/\d+|\d+%/);
      expect(i.n).toBeGreaterThanOrEqual(0);
    }
    expect(ins.some((i) => i.detail.includes('Rumble'))).toBe(true);
  });
});
