// Pong overlay. Online matches are simulated on the server; practice matches run locally vs a CPU.
// Whichever side you are, your paddle is always drawn on the left.
import { PONG, createMatch, stepMatch, setTarget } from '../shared/pong-sim.js';

const { W, H, PADDLE_H, PADDLE_W, PADDLE_X, BALL } = PONG;

let audio;
function beep(freq, dur = 0.06, vol = 0.08) {
  try {
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'square';
    o.frequency.value = freq;
    g.gain.value = vol;
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + dur);
  } catch { /* audio not available */ }
}

export class PongUI {
  constructor({ onInput, onForfeit, onClose }) {
    this.onInput = onInput;
    this.onForfeit = onForfeit;
    this.onClose = onClose;
    this.active = false;

    this.el = document.getElementById('pong');
    this.canvas = this.el.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.title = this.el.querySelector('.pong-title');
    this.result = this.el.querySelector('.pong-result');
    this.resultText = this.el.querySelector('.pong-result-text');
    this.el.querySelector('.pong-quit').onclick = () => this.quit();
    this.el.querySelector('.pong-back').onclick = () => this.close();

    this.keys = { up: false, down: false };
    this.target = H / 2;
    this.canvas.addEventListener('pointermove', (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.target = ((e.clientY - r.top) / r.height) * H;
    });
    this.canvas.addEventListener('touchmove', (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.target = ((e.touches[0].clientY - r.top) / r.height) * H;
      e.preventDefault();
    }, { passive: false });
    window.addEventListener('keydown', (e) => this._key(e, true));
    window.addEventListener('keyup', (e) => this._key(e, false));
  }

  _key(e, down) {
    if (!this.active) return;
    if (['KeyW', 'ArrowUp'].includes(e.code)) { this.keys.up = down; e.preventDefault(); }
    if (['KeyS', 'ArrowDown'].includes(e.code)) { this.keys.down = down; e.preventDefault(); }
    if (down && e.code === 'Escape' && !this.result.hidden) this.close();
  }

  _open(leftName, rightName) {
    this.active = true;
    this.el.hidden = false;
    this.result.hidden = true;
    this.title.textContent = `${leftName}  vs  ${rightName}`;
    this.target = H / 2;
    this.lastScore = [0, 0];
    this.lastV = [0, 0];
    this._last = performance.now();
    cancelAnimationFrame(this._raf);
    const loop = (now) => {
      const dt = Math.min(0.05, (now - this._last) / 1000);
      this._last = now;
      this._tick(dt);
      if (this.active) this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }

  startCPU(myName) {
    this.mode = 'cpu';
    this.side = 0;
    this.match = createMatch();
    this.cpu = { aim: H / 2, err: 0 };
    this._open(myName, 'CPU');
  }

  startOnline(side, myName, oppName) {
    this.mode = 'online';
    this.side = side;
    this.state = null;
    this.myPaddle = H / 2;
    this.oppPaddle = H / 2;
    this._sendT = 0;
    this._open(myName, oppName);
  }

  applyServerState(s) {
    if (this.mode !== 'online') return;
    this.state = s;
    this.stateAt = performance.now();
  }

  showResult(text) {
    this.result.hidden = false;
    this.resultText.textContent = text;
    this.ended = true;
  }

  quit() {
    if (this.mode === 'online' && !this.ended) this.onForfeit?.();
    this.close();
  }

  close() {
    this.active = false;
    this.ended = false;
    this.el.hidden = true;
    cancelAnimationFrame(this._raf);
    this.onClose?.();
  }

  _tick(dt) {
    if (this.keys.up) this.target -= 700 * dt;
    if (this.keys.down) this.target += 700 * dt;
    this.target = Math.max(0, Math.min(H, this.target));

    let view;
    if (this.mode === 'cpu') {
      const m = this.match;
      setTarget(m, 0, this.target);
      this._cpu(dt);
      const before = m.phase;
      stepMatch(m, dt);
      if (before !== 'over' && m.phase === 'over') {
        this.showResult(m.winner === 0 ? 'You win! 🎉' : 'The CPU wins. Try again?');
      }
      view = { ball: m.ball, mine: m.paddles[0], opp: m.paddles[1], score: [m.score[0], m.score[1]], phase: m.phase };
    } else {
      // Send our paddle target ~30 times a second; predict our own paddle locally for snappy controls.
      this._sendT -= dt;
      if (this._sendT <= 0) { this.onInput?.(this.target); this._sendT = 1 / 30; }
      const d = Math.max(PADDLE_H / 2, Math.min(H - PADDLE_H / 2, this.target)) - this.myPaddle;
      this.myPaddle += Math.max(-PONG.PADDLE_SPEED * dt, Math.min(PONG.PADDLE_SPEED * dt, d));
      const s = this.state;
      if (s) {
        const age = Math.min(0.1, (performance.now() - this.stateAt) / 1000);
        let bx = s.b[0], by = s.b[1];
        if (s.ph === 'play') { bx += s.b[2] * age; by += s.b[3] * age; }
        by = Math.max(BALL / 2, Math.min(H - BALL / 2, by));
        const vx = this.side === 1 ? -s.b[2] : s.b[2];
        this.oppPaddle += (s.p[1 - this.side] - this.oppPaddle) * Math.min(1, dt * 20);
        view = {
          ball: { x: this.side === 1 ? W - bx : bx, y: by, vx, vy: s.b[3] },
          mine: this.myPaddle, opp: this.oppPaddle,
          score: [s.s[this.side], s.s[1 - this.side]], phase: s.ph,
        };
      } else {
        view = { ball: { x: W / 2, y: H / 2, vx: 0, vy: 0 }, mine: this.myPaddle, opp: this.oppPaddle, score: [0, 0], phase: 'serve' };
      }
    }
    this._sounds(view);
    this._draw(view);
  }

  _cpu(dt) {
    const m = this.match, b = m.ball, c = this.cpu;
    let desired = H / 2;
    if (m.phase === 'play' && b.vx > 0) {
      // Predict where the ball crosses the CPU's paddle, with some human-ish error.
      const t = (W - PADDLE_X - b.x) / b.vx;
      let y = b.y + b.vy * t;
      const span = H - BALL;
      y = ((y - BALL / 2) % (2 * span) + 2 * span) % (2 * span);
      y = (y > span ? 2 * span - y : y) + BALL / 2;
      desired = y + c.err;
    }
    if (Math.sign(b.vx) !== Math.sign(c.lastVx || 0)) c.err = (Math.random() - 0.5) * 110;
    c.lastVx = b.vx;
    c.aim += (desired - c.aim) * Math.min(1, dt * 4.5);
    setTarget(m, 1, c.aim);
  }

  _sounds(v) {
    if (v.score[0] !== this.lastScore[0] || v.score[1] !== this.lastScore[1]) {
      beep(v.score[0] > this.lastScore[0] ? 880 : 220, 0.25, 0.07);
      this.lastScore = [...v.score];
    } else if (v.phase === 'play') {
      if (this.lastV[0] && Math.sign(v.ball.vx) !== Math.sign(this.lastV[0])) beep(520);
      else if (this.lastV[1] && Math.sign(v.ball.vy) !== Math.sign(this.lastV[1])) beep(300, 0.04, 0.05);
    }
    this.lastV = [v.ball.vx, v.ball.vy];
  }

  _draw(v) {
    const c = this.canvas, g = this.ctx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = c.clientWidth, ch = c.clientHeight;
    if (c.width !== Math.round(cw * dpr) || c.height !== Math.round(ch * dpr)) {
      c.width = Math.round(cw * dpr);
      c.height = Math.round(ch * dpr);
    }
    g.setTransform((c.width / W), 0, 0, (c.height / H), 0, 0);
    g.fillStyle = '#0d2a1c';
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    for (let y = 8; y < H; y += 28) g.fillRect(W / 2 - 2, y, 4, 14);
    g.font = 'bold 64px ui-monospace, Menlo, monospace';
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillText(String(v.score[0]), W / 2 - 80, 80);
    g.fillText(String(v.score[1]), W / 2 + 80, 80);

    g.fillStyle = '#ffffff';
    g.fillRect(PADDLE_X - PADDLE_W / 2, v.mine - PADDLE_H / 2, PADDLE_W, PADDLE_H);
    g.fillStyle = '#d7e6dc';
    g.fillRect(W - PADDLE_X - PADDLE_W / 2, v.opp - PADDLE_H / 2, PADDLE_W, PADDLE_H);
    if (v.phase !== 'over') {
      g.fillStyle = '#ffffff';
      g.fillRect(v.ball.x - BALL / 2, v.ball.y - BALL / 2, BALL, BALL);
    }
    if (v.phase === 'serve') {
      g.font = '18px system-ui, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.fillText(`First to ${PONG.WIN} · move with mouse, W/S or ↑/↓`, W / 2, H - 24);
    }
  }
}
