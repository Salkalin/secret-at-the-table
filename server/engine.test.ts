import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from './engine.js';

function team(id: string, name: string): E.TeamState {
  return {
    id,
    name,
    score: 0,
    captainId: `sock-${id}`,
    captainName: name,
    vote: null,
    joinedAt: Date.now(),
    roundScores: [],
    players: [{ socketId: `sock-${id}`, nickname: name, joinedAt: Date.now() }]
  };
}

test('publicState не раскрывает убийцу, секреты и будущие улики', () => {
  const s = E.createInitialState('TEST', 'dinner');
  s.teams = [team('t1', 'Стол 1')];
  s.round = 1;
  s.phase = 'discussion';
  s.roundStartedAt = Date.now() - 1000;

  const pub: any = E.publicState(s, { revealSolution: false });
  assert.equal(pub.killerId, undefined);
  assert.equal(pub.solution, undefined);
  assert.equal(pub.fullSuspects, undefined);
  assert.equal(pub.scenario.clues, undefined);
  assert.ok(pub.clues.length === 0);
  assert.equal(JSON.stringify(pub).includes('isGuilty'), false);
  assert.equal(JSON.stringify(pub).includes('"secret"'), false);
  assert.ok(pub.clueSlots.length > 0);
  assert.equal(
    Object.prototype.hasOwnProperty.call(pub.clueSlots[0], 'desc'),
    false
  );
});

test('ведущий получает killerId, но не разгадку', () => {
  const s = E.createInitialState('TEST', 'dinner');
  const host: any = E.publicState(s, { revealSolution: false, isHost: true });
  assert.equal(host.killerId, 's3');
  assert.equal(host.solution, undefined);
  assert.ok(Array.isArray(host.eliminationOrder));
  assert.ok(host.scenario.suspects.every((x: any) => !('isGuilty' in x)));
});

test('разгадка появляется только при revealSolution', () => {
  const s = E.createInitialState('TEST', 'dinner');
  s.phase = 'end';
  const end: any = E.publicState(s, { revealSolution: true });
  assert.equal(end.killerId, 's3');
  assert.ok(end.solution.length > 0);
  assert.ok(end.fullSuspects.some((x: any) => x.isGuilty));
});

test('resetSession сохраняет команды, капитанов и hostKey', () => {
  const s = E.createInitialState('TEST', 'dinner');
  s.hostKey = 'host-secret';
  s.phase = 'story';
  s.round = 2;
  s.teams = [{ ...team('t1', 'Стол 1'), score: 500, vote: 's1', roundScores: [100, 400] }];

  const ns = E.resetSession(s);
  assert.equal(ns.hostKey, 'host-secret');
  assert.equal(ns.phase, 'lobby');
  assert.equal(ns.round, 0);
  assert.equal(ns.teams.length, 1);
  assert.equal(ns.teams[0].score, 0);
  assert.equal(ns.teams[0].vote, null);
  assert.deepEqual(ns.teams[0].roundScores, []);
  assert.equal(ns.teams[0].captainName, 'Стол 1');
  assert.equal(ns.teams[0].players.length, 1);
});

test('пауза не переезжает в следующую фазу', () => {
  const s = E.createInitialState('TEST', 'dinner');
  s.phase = 'discussion';
  s.round = 1;
  s.roundStartedAt = Date.now() - 5000;
  s.roundPausedAt = Date.now() - 1000;
  s.roundPausedTotalMs = 3000;

  const ns = E.nextPhase(s);
  assert.equal(ns.phase, 'voting');
  assert.equal(ns.roundPausedAt, null);
  assert.equal(ns.roundPausedTotalMs, 0);
});

test('resetSession сохраняет кастомный конструктор', () => {
  const s = E.createInitialState('TEST', 'custom', false, { isCustom: true });
  s.customSetup = {
    type: 'Убийство',
    victim: 'Гость',
    weapon: 'Нож',
    place: 'Кухня',
    time: '23:00',
    details: ''
  };
  s.customCards = [
    {
      teamId: 't1',
      name: 'Стол 1',
      role: 'Шеф',
      hook: 'Хук',
      motive: 'Мотив',
      alibi: 'Алиби',
      location: 'Кухня',
      partner: 'Один'
    }
  ];
  s.hostClaimed = true;

  const ns = E.resetSession(s);
  assert.equal(ns.isCustom, true);
  assert.equal(ns.customSetup?.victim, 'Гость');
  assert.equal(ns.customCards?.length, 1);
  assert.equal(ns.customGenerated, false);
  assert.equal(ns.hostClaimed, true);
});

test('joinKey виден экрану/ведущему, но не игрокам', () => {
  const s = E.createInitialState('TEST', 'dinner');
  s.joinKey = 'join-secret';
  s.teams = [team('t1', 'Стол 1')];
  s.teams[0].players[0].token = 'player-secret';

  const play: any = E.publicState(s, { revealSolution: false });
  const screen: any = E.publicState(s, { revealSolution: false, isScreen: true });
  const host: any = E.publicState(s, { revealSolution: false, isHost: true });

  assert.equal(play.joinKey, undefined);
  assert.equal(screen.joinKey, 'join-secret');
  assert.equal(host.joinKey, 'join-secret');
  assert.equal(JSON.stringify(play).includes('player-secret'), false);
  assert.equal(JSON.stringify(host).includes('player-secret'), false);
  assert.equal(play.teams[0].players[0].token, undefined);
});

test('migrateState дополняет старое состояние полями текущей версии', () => {
  const old: any = {
    code: 'OLD',
    scenarioId: 'dinner',
    phase: 'story',
    round: 2
  };
  const s = E.migrateState(old);
  assert.equal(s.stateVersion, E.CURRENT_STATE_VERSION);
  assert.equal(s.phase, 'story');
  assert.equal(s.round, 2);
  assert.ok((s.lastActivityAt || 0) > 0);
  assert.deepEqual(s.teams, []);
  assert.equal(E.isLegacyState(old), true);
  assert.equal(
    E.isLegacyState({ ...old, joinKey: 'j' }),
    false
  );
});
