const { test } = require('node:test');
const assert = require('node:assert/strict');
const Board = require('../zhangcheng/play.js');
const radii = [18,22,26,30,35,40,46,52,59,66,75,85];
const advance = (board, frames) => {
  for (let i = 0; i < frames && !board.lost; i++) board.updateOverflow(1 / 120);
};

test('an incoming piece above the line does not start the timer', () => {
  const board = new Board(radii);
  board.add(0, 120, 30);
  advance(board, 300);
  assert.equal(board.danger, 0);
  assert.equal(board.lost, false);
});
test('a landed pile gets two seconds even when it shakes near the line', () => {
  const board = new Board(radii);
  const piece = board.add(3, 110, board.line + radii[3] - 1);
  piece.landed = true;
  advance(board, 120);
  piece.y += 2;
  piece.vy = 60;
  advance(board, 119);
  assert.equal(board.lost, false);
  advance(board, 2);
  assert.equal(board.lost, true);
});
test('rescuing the pile clears the whole warning and a restart clears the round', () => {
  const board = new Board(radii);
  const piece = board.add(3, 110, board.line + radii[3] - 4);
  piece.landed = true;
  advance(board, 200);
  piece.y = board.line + radii[3] + 3;
  advance(board, 1);
  assert.equal(board.danger, 0);
  board.reset();
  assert.equal(board.lost, false);
  assert.equal(board.balls.length, 0);
});
test('a merge retains pile membership and awards precisely one merge', () => {
  const board = new Board(radii);
  const a = board.add(0, 150, 200), b = board.add(0, 170, 200);
  a.landed = true;
  board.solvePair(a, b);
  assert.equal(board.balls.length, 1);
  assert.equal(board.balls[0].landed, true);
  assert.equal(board.score, 2);
});
test('two airborne pieces touching do not become a settled pile', () => {
  const board = new Board(radii);
  const a = board.add(1, 100, 70), b = board.add(2, 100, 106);
  board.solvePair(a, b);
  assert.equal(a.landed || b.landed, false);
});
