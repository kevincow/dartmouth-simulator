// Pong rules, shared by the server (authoritative online matches) and the client (practice vs CPU).
// Field units: W x H. Side 0 is the left paddle, side 1 the right paddle.
export const PONG = {
  W: 800,
  H: 500,
  PADDLE_H: 90,
  PADDLE_W: 12,
  PADDLE_X: 28, // distance from each wall to the paddle's center
  BALL: 12,
  PADDLE_SPEED: 950,
  START_SPEED: 430,
  MAX_SPEED: 1050,
  SPEEDUP: 1.06,
  WIN: 5,
  SERVE_DELAY: 1.1,
};

const { W, H, PADDLE_H, PADDLE_W, PADDLE_X, BALL } = PONG;

export function createMatch() {
  return {
    ball: { x: W / 2, y: H / 2, vx: 0, vy: 0 },
    paddles: [H / 2, H / 2],
    targets: [H / 2, H / 2],
    score: [0, 0],
    phase: 'serve', // 'serve' | 'play' | 'over'
    timer: 1.6,
    receiver: Math.random() < 0.5 ? 0 : 1,
    winner: -1,
  };
}

export function setTarget(m, side, y) {
  if (!Number.isFinite(y)) return;
  m.targets[side] = Math.max(0, Math.min(H, y));
}

const clampPaddle = (y) => Math.max(PADDLE_H / 2, Math.min(H - PADDLE_H / 2, y));

export function stepMatch(m, dt) {
  for (let i = 0; i < 2; i++) {
    const d = clampPaddle(m.targets[i]) - m.paddles[i];
    const max = PONG.PADDLE_SPEED * dt;
    m.paddles[i] += Math.max(-max, Math.min(max, d));
  }
  if (m.phase === 'over') return;

  if (m.phase === 'serve') {
    m.ball.x = W / 2; m.ball.y = H / 2; m.ball.vx = 0; m.ball.vy = 0;
    m.timer -= dt;
    if (m.timer <= 0) {
      const dir = m.receiver === 0 ? -1 : 1;
      const a = (Math.random() - 0.5) * 0.9;
      m.ball.vx = dir * PONG.START_SPEED * Math.cos(a);
      m.ball.vy = PONG.START_SPEED * Math.sin(a);
      m.phase = 'play';
    }
    return;
  }

  // Sub-step so a fast ball can never tunnel through a paddle.
  const b = m.ball;
  const speed = Math.hypot(b.vx, b.vy);
  const steps = Math.max(1, Math.ceil((speed * dt) / 6));
  const h = dt / steps;
  for (let s = 0; s < steps; s++) {
    b.x += b.vx * h;
    b.y += b.vy * h;
    if (b.y < BALL / 2) { b.y = BALL / 2; b.vy = Math.abs(b.vy); }
    if (b.y > H - BALL / 2) { b.y = H - BALL / 2; b.vy = -Math.abs(b.vy); }

    const leftFace = PADDLE_X + PADDLE_W / 2;
    const rightFace = W - PADDLE_X - PADDLE_W / 2;
    if (b.vx < 0 && b.x - BALL / 2 <= leftFace && b.x - BALL / 2 >= leftFace - 14) {
      if (Math.abs(b.y - m.paddles[0]) <= PADDLE_H / 2 + BALL / 2) bounce(m, 0, leftFace + BALL / 2);
    } else if (b.vx > 0 && b.x + BALL / 2 >= rightFace && b.x + BALL / 2 <= rightFace + 14) {
      if (Math.abs(b.y - m.paddles[1]) <= PADDLE_H / 2 + BALL / 2) bounce(m, 1, rightFace - BALL / 2);
    }

    if (b.x < -BALL) return point(m, 1);
    if (b.x > W + BALL) return point(m, 0);
  }
}

function bounce(m, side, x) {
  const b = m.ball;
  const offset = Math.max(-1, Math.min(1, (b.y - m.paddles[side]) / (PADDLE_H / 2)));
  const angle = offset * 0.95; // up to ~55 degrees off horizontal
  const speed = Math.min(PONG.MAX_SPEED, Math.hypot(b.vx, b.vy) * PONG.SPEEDUP);
  const dir = side === 0 ? 1 : -1;
  b.vx = dir * speed * Math.cos(angle);
  b.vy = speed * Math.sin(angle);
  b.x = x;
}

function point(m, scorer) {
  m.score[scorer]++;
  if (m.score[scorer] >= PONG.WIN) {
    m.phase = 'over';
    m.winner = scorer;
    m.ball.vx = m.ball.vy = 0;
    return;
  }
  m.phase = 'serve';
  m.timer = PONG.SERVE_DELAY;
  m.receiver = 1 - scorer; // the player who lost the point receives the next serve
}

// Compact wire format for online matches.
export function packState(m) {
  const r = (v) => Math.round(v * 10) / 10;
  return { b: [r(m.ball.x), r(m.ball.y), r(m.ball.vx), r(m.ball.vy)], p: [r(m.paddles[0]), r(m.paddles[1])], s: m.score, ph: m.phase };
}
