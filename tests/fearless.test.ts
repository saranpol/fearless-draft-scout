import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, DRAFT_ORDER, auditFearless, draftMatchesOrder, fearlessLocks, illegalReason, nextSlot, picksOf, type DraftState, type RuleSet } from '../src/core/fearless.ts';
import { A_POOL, B_POOL, makeSeries } from './fixtures.ts';

describe('DRAFT_ORDER', () => {
  it('is the 20-step tournament draft: 10 bans, 10 picks, FP/SP alternation', () => {
    expect(DRAFT_ORDER).toHaveLength(20);
    expect(DRAFT_ORDER.filter((s) => s.type === 'ban')).toHaveLength(10);
    expect(DRAFT_ORDER.map((s) => `${s.who}${s.type[0]}`).join(' ')).toBe(
      'FPb SPb FPb SPb FPb SPb FPp SPp SPp FPp FPp SPp SPb FPb SPb FPb SPp FPp FPp SPp');
    expect(DRAFT_ORDER[16].label).toBe('SP P4');
  });
});

const played = [
  { number: 1, picks: [{ teamId: 'A', champ: 'Rumble' }, { teamId: 'B', champ: 'Gnar' }] },
  { number: 2, picks: [{ teamId: 'A', champ: 'Vi' }] },
];

describe('fearlessLocks', () => {
  it('hard: champions played by either team are locked for both', () => {
    const locks = fearlessLocks(DEFAULT_RULES, played, 3, 'A');
    expect([...locks.keys()].sort()).toEqual(['Gnar', 'Rumble', 'Vi']);
    expect(locks.get('Gnar')).toEqual({ champ: 'Gnar', teamId: 'B', game: 1 });
  });
  it('only counts earlier games', () => {
    expect([...fearlessLocks(DEFAULT_RULES, played, 2, 'A').keys()].sort()).toEqual(['Gnar', 'Rumble']);
    expect(fearlessLocks(DEFAULT_RULES, played, 1, 'A').size).toBe(0);
  });
  it('soft: only your own champions are locked', () => {
    const soft: RuleSet = { ...DEFAULT_RULES, mode: 'soft' };
    expect([...fearlessLocks(soft, played, 3, 'B').keys()]).toEqual(['Gnar']);
  });
  it('off and final-game reset', () => {
    expect(fearlessLocks({ ...DEFAULT_RULES, mode: 'off' }, played, 3, 'A').size).toBe(0);
    const reset: RuleSet = { mode: 'hard', bestOf: 3, resetInFinalGame: true };
    expect(fearlessLocks(reset, played, 3, 'A').size).toBe(0);
    expect(fearlessLocks(reset, played, 2, 'A').size).toBe(2);
  });
});

describe('illegalReason', () => {
  const state: DraftState = { fpTeamId: 'A', spTeamId: 'B', actions: [] };
  it('allows bans of anything unused, blocks fearless picks', () => {
    expect(illegalReason(DEFAULT_RULES, played, 3, state, 'Rumble')).toBeNull(); // slot 1 is a ban
    const atPick = { ...state, actions: DRAFT_ORDER.slice(0, 6).map((_, i) => ({ seq: i + 1, champ: `X${i}` })) };
    expect(nextSlot(atPick)?.type).toBe('pick');
    expect(illegalReason(DEFAULT_RULES, played, 3, atPick, 'Rumble')).toMatch(/Fearless: played in game 1/);
    expect(illegalReason(DEFAULT_RULES, played, 3, atPick, 'X2')).toMatch(/Already/);
    expect(illegalReason(DEFAULT_RULES, played, 3, atPick, 'Azir')).toBeNull();
  });
  it('picksOf maps pick slots to teams', () => {
    const acts = DRAFT_ORDER.slice(0, 9).map((_, i) => ({ seq: i + 1, champ: `C${i}` }));
    expect(picksOf({ fpTeamId: 'A', spTeamId: 'B', actions: acts })).toEqual([
      { teamId: 'A', champ: 'C6' }, { teamId: 'B', champ: 'C7' }, { teamId: 'B', champ: 'C8' }]);
  });
});

describe('auditFearless', () => {
  it('detects same-team and cross-team repeats and checks draft order', () => {
    const ok = makeSeries('s1', ['A', 'B'], [
      { fp: 'A', sp: 'B', picks: { A: A_POOL, B: B_POOL }, winner: 'A' },
      { fp: 'B', sp: 'A', picks: { A: ['Gwen', 'Xin Zhao', 'Ahri', 'Jinx', 'Leona'], B: ['Jax', 'Lee Sin', 'Syndra', 'Kalista', 'Rakan'] }, winner: 'B' },
    ]);
    const cross = makeSeries('s2', ['A', 'B'], [
      { fp: 'A', sp: 'B', picks: { A: A_POOL, B: B_POOL }, winner: 'A' },
      { fp: 'A', sp: 'B', picks: { A: ['Gwen', 'Xin Zhao', 'Ahri', 'Jinx', 'Leona'], B: ['Rumble', 'Lee Sin', 'Syndra', 'Kalista', 'Rakan'] }, winner: 'B' },
    ]);
    const a = auditFearless([ok, cross]);
    expect(a).toMatchObject({ seriesChecked: 2, sameTeamRepeats: 0, crossTeamRepeats: 1, orderMatches: 4, orderChecked: 4 });
    expect(draftMatchesOrder(ok.games[0].draft)).toBe(true);
    expect(draftMatchesOrder(ok.games[0].draft.slice(1))).toBe(false);
  });
});
