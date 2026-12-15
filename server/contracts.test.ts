import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hostActionSchema,
  playerJoinSchema,
  teamVoteSchema,
  traceSchema
} from '../shared/contracts.js';

test('контракты отклоняют некорректные socket-payload', () => {
  assert.equal(playerJoinSchema.safeParse({ code: 'AB', nickname: 'X' }).success, false);
  assert.equal(playerJoinSchema.safeParse({ code: 'ABCD', nickname: '   ' }).success, false);
  assert.equal(hostActionSchema.safeParse({ code: '' }).success, false);
  assert.equal(hostActionSchema.safeParse(null).success, false);
  assert.equal(teamVoteSchema.safeParse({ code: 'ABCD', suspectId: '' }).success, false);
  assert.equal(traceSchema.safeParse({ code: 'ABCD', event: '' }).success, false);
});

test('контракты нормализуют корректные payload', () => {
  const p = playerJoinSchema.parse({
    code: 'ABCD',
    nickname: '  Капитан  '
  });
  assert.equal(p.nickname, 'Капитан');
  assert.equal(p.wantCaptain, false);
  assert.equal(hostActionSchema.parse({ code: 'ABCD' }).code, 'ABCD');
});
