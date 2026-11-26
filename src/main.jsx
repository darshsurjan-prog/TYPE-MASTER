import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import wordList from 'an-array-of-english-words';
import Peer from 'peerjs';
import { Play, Keyboard, Trophy, Volume2, VolumeX, Pause, RotateCcw, Home, Zap, Crosshair, Shield, Clock3, Target, Sparkles, ChevronRight, Radio, Rocket, Volume1 } from 'lucide-react';
import './style.css';

const MODES = {
  Easy: { speed: 27, spawn: 1900, min: 3, max: 5, lives: 5, cap: 3 },
  Medium: { speed: 40, spawn: 1450, min: 4, max: 8, lives: 4, cap: 5 },
  Hard: { speed: 57, spawn: 1120, min: 6, max: 11, lives: 3, cap: 7 },
  Survival: { speed: 34, spawn: 1550, min: 3, max: 12, lives: 4, cap: 8 },
  Stages: { speed: 27, spawn: 1900, min: 3, max: 5, lives: 5, cap: 3 },
};
const rand = (a, b) => Math.random() * (b - a) + a;
const cleanWordList = [...new Set(wordList.map(w => String(w).toLowerCase()).filter(w => /^[a-z]+$/.test(w) && w.length >= 3 && w.length <= 15))];
const MODE_COPY = {
  Easy: ['CADET TRAINING', 'Calm traffic · short targets', 'A gentle launch sequence'],
  Medium: ['COMBAT PATROL', 'Balanced traffic · mixed targets', 'For pilots finding their rhythm'],
  Hard: ['DEEP SPACE ASSAULT', 'Dense waves · advanced vocabulary', 'Precision is everything'],
  Survival: ['ENDLESS PROTOCOL', 'Threat level rises over time', 'How long can you hold the line?'],
  Stages: ['CAMPAIGN PROTOCOL', 'Progress through 10 escalating sectors', 'Clear each wave to advance'],
};

function App() {
  const canvas = useRef(null), game = useRef(null), input = useRef(null), audio = useRef(null), typedRef = useRef('');
  const [screen, setScreen] = useState('home');
  const [mode, setMode] = useState('Medium');
  const [typed, setTyped] = useState('');
  const [stats, setStats] = useState({ score: 0, kills: 0, accuracy: 100, combo: 0, lives: 4, time: 0, level: 1 });
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [leaderboard, setLeaderboard] = useState(() => { try { return JSON.parse(localStorage.getItem('typemaster-scores') || '[]'); } catch { return []; } });
  const [final, setFinal] = useState(null);
  const [showHelp, setShowHelp] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [showDuel, setShowDuel] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [duelStatus, setDuelStatus] = useState('idle');
  const [opponent, setOpponent] = useState(null);
  const [duelRole, setDuelRole] = useState('');
  const peerRef = useRef(null), connRef = useRef(null);
  const wordCount = useMemo(() => cleanWordList.length.toLocaleString(), []);

  useEffect(() => { typedRef.current = typed; }, [typed]);

  const sound = useCallback((freq = 440, duration = .09, type = 'sine', volume = .055) => {
    if (muted || !soundOn) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = audio.current || (audio.current = new Ctx());
      if (ctx.state === 'suspended') ctx.resume();
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type; osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + duration);
      osc.connect(gain); gain.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + duration);
    } catch { /* Audio is optional; gameplay remains available. */ }
  }, [muted, soundOn]);

  const start = useCallback((selectedMode = mode) => {
    const cfg = MODES[selectedMode] || MODES.Easy;
    const pool = cleanWordList.filter(w => w.length >= cfg.min && w.length <= Math.max(cfg.max + 3, cfg.max));
    // Shuffle once per run. A word is consumed once and never repeats in the same run.
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    game.current = {
      enemies: [], shots: [], particles: [], stars: Array.from({ length: 150 }, () => ({ x: Math.random(), y: Math.random(), z: rand(.2, 1), tw: rand(0, 6) })),
      pool, used: new Set(), last: 0, spawn: 0, startedAt: performance.now(), elapsed: 0,
      score: 0, kills: 0, combo: 0, bestCombo: 0, lives: cfg.lives, mistakes: 0, hits: 0,
      nextId: 1, lastHudSecond: -1, over: false, mode: selectedMode, level: 1, shake: 0,
    };
    setMode(selectedMode); setTyped(''); typedRef.current = ''; setPaused(false); setFinal(null);
    setStats({ score: 0, kills: 0, accuracy: 100, combo: 0, lives: cfg.lives, time: 0, level: 1 });
    setScreen('game'); setTimeout(() => input.current?.focus(), 100);
  }, [mode]);

  const endGame = useCallback(() => {
    const g = game.current;
    if (!g || g.over) return;
    g.over = true;
    const result = { score: g.score, mode: g.mode, kills: g.kills, accuracy: g.hits + g.mistakes ? Math.round(g.hits / (g.hits + g.mistakes) * 100) : 100, bestCombo: g.bestCombo, date: new Date().toLocaleDateString() };
    setFinal(result);
    setLeaderboard(old => {
      const next = [...old, result].sort((a, b) => b.score - a.score).slice(0, 8);
      try { localStorage.setItem('typemaster-scores', JSON.stringify(next)); } catch { /* storage may be unavailable */ }
      return next;
    });
    setScreen('over');
  }, []);

  const typeWord = useCallback((value) => {
    const g = game.current;
    if (!g || g.over || paused || screen !== 'game') return;
    const clean = value.toLowerCase().replace(/[^a-z]/g, '').slice(0, 20);
    setTyped(clean); typedRef.current = clean;
    if (!clean) return;
    const match = g.enemies.find(e => !e.locked && e.word === clean) || g.enemies.find(e => !e.locked && e.word.startsWith(clean));
    if (!match) {
      if (clean.length > 0) {
        g.mistakes++;
        g.combo = 0;
        setStats(s => ({ ...s, combo: 0, accuracy: Math.round(g.hits / (g.hits + g.mistakes) * 100) }));
      }
      sound(145, .055, 'square', .025);
      return;
    }
    if (clean === match.word) {
      g.hits++; g.kills++; g.combo++; g.bestCombo = Math.max(g.bestCombo, g.combo);
      const multiplier = Math.min(5, 1 + Math.floor((g.combo - 1) / 3));
      g.score += (match.word.length * 12 + 35) * multiplier;
      match.locked = true;
      g.shots.push({ x: 0, y: 0, targetId: match.id, progress: 0, duration: .22, trail: [] });
      g.particles.push(...Array.from({ length: 8 }, () => ({ x: match.x, y: match.y, vx: rand(-70, 70), vy: rand(-70, 70), life: rand(.2, .45), max: .45, hue: rand(175, 225) })));
      sound(690, .07, 'sawtooth', .04); sound(1120, .13, 'triangle', .045);
      setTyped(''); typedRef.current = '';
      setStats(s => ({ ...s, score: g.score, kills: g.kills, combo: g.combo, accuracy: Math.round(g.hits / (g.hits + g.mistakes) * 100) }));
    }
  }, [paused, screen, sound]);

  useEffect(() => {
    if (screen !== 'game') return;
    const c = canvas.current, ctx = c.getContext('2d');
    let raf, alive = true;
    const resize = () => {
      const r = c.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      c.width = Math.max(1, Math.floor(r.width * dpr)); c.height = Math.max(1, Math.floor(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize(); window.addEventListener('resize', resize);
    const rounded = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
    const drawRocket = (x, y, scale = 1, flame = true) => {
      ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
      if (flame) {
        const flick = 13 + Math.sin(performance.now() / 55) * 5;
        const fg = ctx.createLinearGradient(0, 12, 0, 36 + flick); fg.addColorStop(0, '#eaffff'); fg.addColorStop(.3, '#4cecff'); fg.addColorStop(1, 'rgba(111,76,255,0)');
        ctx.fillStyle = fg; ctx.shadowColor = '#35eaff'; ctx.shadowBlur = 22;
        ctx.beginPath(); ctx.moveTo(-7, 12); ctx.quadraticCurveTo(-8, 25, 0, 39 + flick); ctx.quadraticCurveTo(8, 25, 7, 12); ctx.fill();
      }
      ctx.shadowColor = '#49eaff'; ctx.shadowBlur = 22;
      const body = ctx.createLinearGradient(-18, -30, 18, 20); body.addColorStop(0, '#f2ffff'); body.addColorStop(.28, '#8baaff'); body.addColorStop(.65, '#314b92'); body.addColorStop(1, '#101a42');
      ctx.fillStyle = body; ctx.strokeStyle = '#9cfaff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, -39); ctx.quadraticCurveTo(17, -17, 13, 13); ctx.lineTo(27, 25); ctx.lineTo(10, 21); ctx.lineTo(0, 27); ctx.lineTo(-10, 21); ctx.lineTo(-27, 25); ctx.lineTo(-13, 13); ctx.quadraticCurveTo(-17, -17, 0, -39); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 14; ctx.fillStyle = '#09213f'; ctx.strokeStyle = '#70f6ff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, -9, 7, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#baffff'; ctx.beginPath(); ctx.ellipse(-2, -12, 2.5, 5, -.3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };
    const drawEnemy = (e, active) => {
      ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(Math.sin(e.phase + performance.now() / 700) * .08);
      ctx.shadowColor = e.locked ? '#68f8ff' : active ? '#fff07b' : '#a36bff'; ctx.shadowBlur = e.locked ? 28 : 18;
      // 3D-ish drone body
      const body = ctx.createLinearGradient(-22, -19, 22, 22); body.addColorStop(0, '#f1dfff'); body.addColorStop(.18, '#9769e8'); body.addColorStop(.55, '#332a72'); body.addColorStop(1, '#0b1437');
      ctx.fillStyle = body; ctx.strokeStyle = e.locked ? '#8dffff' : active ? '#fff08b' : '#bd8aff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(23, -9); ctx.lineTo(29, 8); ctx.lineTo(0, 22); ctx.lineTo(-29, 8); ctx.lineTo(-23, -9); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 9; ctx.fillStyle = '#061326'; ctx.beginPath(); ctx.ellipse(0, -1, 9, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = e.locked ? '#aaffff' : '#ffb9ef'; ctx.beginPath(); ctx.arc(0, -1, 3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#7c7cff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-22, 2); ctx.lineTo(-37, 12); ctx.moveTo(22, 2); ctx.lineTo(37, 12); ctx.stroke();
      // Holographic word plate
      ctx.shadowBlur = 12; ctx.fillStyle = 'rgba(4,12,35,.88)'; ctx.strokeStyle = active ? '#fff08b' : '#6ceeff'; ctx.lineWidth = 1;
      rounded(-Math.max(40, e.word.length * 4.5 + 12), -54, Math.max(80, e.word.length * 9 + 24), 20, 5); ctx.fill(); ctx.stroke();
      ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (active) { ctx.fillStyle = '#fff08b'; ctx.fillText(typedRef.current, 0, -44); const rest = e.word.slice(typedRef.current.length); ctx.fillStyle = '#e9f7ff'; ctx.fillText(rest, ctx.measureText(typedRef.current).width / 2 + ctx.measureText(rest).width / 2, -44); }
      else { ctx.fillStyle = '#e8faff'; ctx.fillText(e.word, 0, -44); }
      if (active) { ctx.strokeStyle = '#fff08b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-24, -29); ctx.lineTo(24, -29); ctx.stroke(); }
      ctx.restore();
    };
    const frame = (now) => {
      if (!alive) return;
      const g = game.current;
      if (!g || g.over) return;
      const w = c.clientWidth, h = c.clientHeight, dt = Math.min((now - (g.last || now)) / 1000, .035); g.last = now;
      if (!paused) {
        g.elapsed = (now - g.startedAt) / 1000;
        const cfg = MODES[g.mode] || MODES.Easy; g.level = g.mode === 'Survival' ? 1 + Math.floor(g.elapsed / 25) : g.mode === 'Stages' ? Math.min(10, 1 + Math.floor(g.kills / 8)) : 1 + Math.floor(g.kills / 12);
        const speedScale = g.mode === 'Survival' ? 1 + g.elapsed / 100 : g.mode === 'Stages' ? 1 + (g.level - 1) * .13 : 1 + Math.floor(g.kills / 16) * .08;
        g.spawn += dt * 1000;
        if (g.spawn > Math.max(520, cfg.spawn / speedScale) && g.pool.length && g.enemies.filter(e => !e.locked).length < cfg.cap) {
          g.spawn = 0;
          const available = g.pool.filter(word => word.length >= cfg.min && word.length <= Math.min(15, cfg.max + Math.floor(g.level / 2)));
          const word = available[0] || g.pool[0];
          if (word) { g.pool.splice(g.pool.indexOf(word), 1); g.enemies.push({ id: g.nextId++, x: rand(55, Math.max(60, w - 55)), y: -55, word, speed: cfg.speed * speedScale * rand(.82, 1.15), phase: rand(0, 6), locked: false }); }
        }
        g.enemies.forEach(e => { if (!e.locked) { e.y += e.speed * dt; e.x += Math.sin(now / 900 + e.phase) * 8 * dt; } });
        // Real travelling projectiles: impact removes the target and triggers the burst.
        g.shots.forEach(s => { s.progress += dt / s.duration; const target = g.enemies.find(e => e.id === s.targetId); if (target) { const sx = w * .5, sy = h - 91; s.x = sx + (target.x - sx) * Math.min(1, s.progress); s.y = sy + (target.y - sy) * Math.min(1, s.progress); s.trail.push({ x: s.x, y: s.y }); if (s.trail.length > 5) s.trail.shift(); } });
        for (let i = g.shots.length - 1; i >= 0; i--) { const s = g.shots[i]; if (s.progress >= 1) { const idx = g.enemies.findIndex(e => e.id === s.targetId); if (idx >= 0) { const e = g.enemies[idx]; g.particles.push(...Array.from({ length: 28 }, () => ({ x: e.x, y: e.y, vx: rand(-155, 155), vy: rand(-155, 155), life: rand(.28, .8), max: .8, hue: rand(175, 285) }))); g.enemies.splice(idx, 1); g.shake = .13; sound(230, .12, 'triangle', .035); } g.shots.splice(i, 1); } }
        for (let i = g.enemies.length - 1; i >= 0; i--) { const e = g.enemies[i]; if (!e.locked && e.y > h - 105) { g.enemies.splice(i, 1); g.lives--; g.combo = 0; g.shake = .25; sound(105, .24, 'square', .06); setStats(s => ({ ...s, lives: g.lives, combo: 0 })); if (g.lives <= 0) { endGame(); return; } } }
        g.particles.forEach(p => { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .985; p.vy *= .985; p.life -= dt; }); g.particles = g.particles.filter(p => p.life > 0);
        g.shake = Math.max(0, g.shake - dt);
      }
      ctx.clearRect(0, 0, w, h);
      const bg = ctx.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#080c24'); bg.addColorStop(.55, '#101238'); bg.addColorStop(1, '#050a1c'); ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      // Distant glowing planet and atmospheric rings
      const px = w * .77, py = h * .19, pr = Math.min(w, h) * .105;
      const halo = ctx.createRadialGradient(px, py, pr * .25, px, py, pr * 1.7); halo.addColorStop(0, 'rgba(157,104,255,.26)'); halo.addColorStop(1, 'rgba(70,96,255,0)'); ctx.fillStyle = halo; ctx.fillRect(px - pr * 2, py - pr * 2, pr * 4, pr * 4);
      const planet = ctx.createRadialGradient(px - pr * .35, py - pr * .4, pr * .05, px, py, pr); planet.addColorStop(0, '#ffc4ed'); planet.addColorStop(.35, '#9d69ca'); planet.addColorStop(.72, '#3b347f'); planet.addColorStop(1, '#111a45'); ctx.fillStyle = planet; ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(px, py); ctx.rotate(-.24); ctx.strokeStyle = 'rgba(122,239,255,.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, 0, pr * 1.75, pr * .48, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      // Stars and parallax
      g.stars.forEach(s => { if (!paused) { s.y += dt * s.z * .035; if (s.y > 1) s.y = 0; } const alpha = .22 + (Math.sin(now / 500 + s.tw) + 1) * .2 * s.z; ctx.fillStyle = `rgba(190,220,255,${alpha})`; ctx.fillRect(s.x * w, s.y * h, s.z * 1.8, s.z * 1.8); });
      // Perspective flight deck grid
      ctx.save(); ctx.globalAlpha = .25; ctx.strokeStyle = '#48c9ff'; ctx.lineWidth = 1; const horizon = h * .64;
      for (let i = -10; i <= 10; i++) { ctx.beginPath(); ctx.moveTo(w * .5 + i * 13, horizon); ctx.lineTo(w * .5 + i * w * .11, h); ctx.stroke(); }
      for (let i = 0; i < 8; i++) { const t = i / 7; const y = horizon + (h - horizon) * t * t; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); } ctx.restore();
      // Holographic edge HUD and reticle
      ctx.save(); ctx.strokeStyle = 'rgba(86,231,255,.5)'; ctx.lineWidth = 1; ctx.setLineDash([5, 7]); rounded(13, 13, w - 26, h - 26, 14); ctx.stroke(); ctx.setLineDash([]);
      const cx = w * .5, cy = h * .54; ctx.strokeStyle = 'rgba(110,242,255,.34)'; ctx.beginPath(); ctx.arc(cx, cy, 34 + Math.sin(now / 400) * 3, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 48, -.5, .5); ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, 48, Math.PI - .5, Math.PI + .5); ctx.stroke();
      ctx.fillStyle = 'rgba(123,242,255,.75)'; ctx.font = '9px ui-monospace,monospace'; ctx.fillText('TARGETING SYSTEM // ACTIVE', 25, h - 25); ctx.textAlign = 'right'; ctx.fillText(`THREATS ${String(g.enemies.filter(e => !e.locked).length).padStart(2, '0')}`, w - 25, h - 25); ctx.restore();
      // Enemy drones
      g.enemies.forEach(e => drawEnemy(e, !!typedRef.current && e.word.startsWith(typedRef.current)));
      // Travelling laser beam and luminous projectile core
      g.shots.forEach(s => { ctx.save(); ctx.strokeStyle = '#68f8ff'; ctx.shadowColor = '#45efff'; ctx.shadowBlur = 22; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(w * .5, h - 91); ctx.lineTo(s.x, s.y); ctx.stroke(); ctx.fillStyle = '#eaffff'; ctx.beginPath(); ctx.arc(s.x, s.y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.restore(); });
      // Explosion particles
      g.particles.forEach(p => { ctx.save(); ctx.globalAlpha = Math.max(0, p.life / p.max); ctx.fillStyle = `hsl(${p.hue},100%,72%)`; ctx.shadowColor = `hsl(${p.hue},100%,65%)`; ctx.shadowBlur = 14; ctx.beginPath(); ctx.arc(p.x, p.y, 1.5 + 2 * p.life / p.max, 0, Math.PI * 2); ctx.fill(); ctx.restore(); });
      // Rocket cockpit glow and ship
      ctx.save(); const sy = h - 77; const cockpitGlow = ctx.createRadialGradient(w * .5, sy, 4, w * .5, sy, 100); cockpitGlow.addColorStop(0, 'rgba(60,233,255,.2)'); cockpitGlow.addColorStop(1, 'rgba(60,233,255,0)'); ctx.fillStyle = cockpitGlow; ctx.fillRect(w * .5 - 100, sy - 100, 200, 200); drawRocket(w * .5, sy, Math.min(1, w / 650), !paused); ctx.restore();
      if (g.shake > 0) { /* subtle impact pulse is represented by the HUD glow */ }
      if (!paused && Math.floor(g.elapsed) !== g.lastHudSecond) { g.lastHudSecond = Math.floor(g.elapsed); setStats(s => ({ ...s, time: g.lastHudSecond, level: g.level })); }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { alive = false; cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [screen, paused, endGame, sound]);

  useEffect(() => {
    const onKey = e => {
      if (screen !== 'game') return;
      if (e.key === 'Escape') { e.preventDefault(); setPaused(p => !p); }
      if (e.key === 'Enter' && paused) { setPaused(false); input.current?.focus(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [screen, paused]);

  const sendDuel = useCallback((payload) => { try { if (connRef.current?.open) connRef.current.send(payload); } catch {} }, []);
  const bindDuelConnection = useCallback((conn) => {
    connRef.current = conn;
    conn.on('open', () => { setDuelStatus('connected'); setOpponent(o => o || { name: 'RIVAL PILOT', score: 0, kills: 0, level: 1, done: false }); });
    conn.on('data', data => {
      if (data?.type === 'hello') setOpponent(o => ({ ...o, name: String(data.name || 'RIVAL PILOT').slice(0,18), score: 0, kills: 0, level: 1, done: false }));
      if (data?.type === 'progress') setOpponent(o => ({ ...o, ...data.stats }));
      if (data?.type === 'finish') setOpponent(o => ({ ...o, ...data.result, done: true }));
    });
    conn.on('close', () => { setDuelStatus('disconnected'); });
    conn.on('error', () => setDuelStatus('error'));
  }, []);
  const createDuelRoom = useCallback(() => {
    const code = Math.random().toString(36).slice(2,8).toUpperCase();
    const peer = new Peer(`typemaster-${code}`);
    peerRef.current = peer; setRoomCode(code); setDuelRole('host'); setDuelStatus('waiting'); setOpponent(null);
    peer.on('connection', conn => { bindDuelConnection(conn); conn.on('open', () => conn.send({ type: 'hello', name: 'RIVAL PILOT' })); });
    peer.on('error', () => setDuelStatus('error'));
  }, [bindDuelConnection]);
  const joinDuelRoom = useCallback(() => {
    const code = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
    if (code.length !== 6) { setDuelStatus('invalid'); return; }
    const peer = new Peer(); peerRef.current = peer; setDuelRole('guest'); setDuelStatus('connecting'); setRoomCode(code); setOpponent(null);
    peer.on('open', () => { const conn = peer.connect(`typemaster-${code}`, { reliable: true }); bindDuelConnection(conn); conn.on('open', () => conn.send({ type: 'hello', name: 'RIVAL PILOT' })); });
    peer.on('error', () => setDuelStatus('error'));
  }, [joinCode, bindDuelConnection]);
  const closeDuel = useCallback(() => { try { connRef.current?.close(); peerRef.current?.destroy(); } catch {} connRef.current = null; peerRef.current = null; setDuelStatus('idle'); setOpponent(null); setDuelRole(''); setShowDuel(false); }, []);
  useEffect(() => {
    if (screen === 'game' && duelRole && duelStatus === 'connected') sendDuel({ type: 'progress', stats: { score: stats.score, kills: stats.kills, level: stats.level, done: false } });
  }, [stats, screen, duelRole, duelStatus, sendDuel]);
  useEffect(() => { if (screen === 'over' && final && duelRole) sendDuel({ type: 'finish', result: { score: final.score, kills: final.kills, accuracy: final.accuracy, done: true } }); }, [screen, final, duelRole, sendDuel]);

  const high = leaderboard[0]?.score || 0;
  return <main className="app">
    <div className="ambient ambient-one"/><div className="ambient ambient-two"/><div className="scanlines"/>
    <header className="topbar"><button className="brand" onClick={() => { setScreen('home'); setPaused(false); }}><span className="brand-symbol"><Rocket size={19}/></span><span>TYPE<span className="brand-accent">MASTER</span><small>TACTICAL FLIGHT SYSTEM</small></span></button><div className="top-right"><span className="system-status"><i/> ALL SYSTEMS NOMINAL</span><button className="icon-btn" title="Toggle sound" onClick={() => setMuted(v => !v)} aria-label="Toggle sound">{muted ? <VolumeX/> : <Volume2/>}</button><button className="icon-btn" title="Toggle fullscreen" onClick={() => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); }} aria-label="Toggle fullscreen">⛶</button></div></header>

    {screen === 'home' && <section className="hero-screen">
      <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-line"/> NEXT-GENERATION NEURAL ARCADE <span className="live-dot"/></div>
        <div className="hero-kicker">FLIGHT SIMULATION / 07</div><h1>TYPE FAST.<br/><em>SHOOT FASTER.</em></h1>
        <p className="hero-description">Your keyboard is the trigger. Your reflexes are the weapon. Pilot a next-gen interceptor and clear the sector one word at a time.</p>
        <div className="hero-actions"><button className="primary-btn" onClick={() => setScreen('select')}><Play size={17} fill="currentColor"/> INITIATE MISSION <ChevronRight size={16}/></button><button className="ghost-btn" onClick={() => setShowHelp(true)}><Keyboard size={16}/> PILOT BRIEFING</button><button className="ghost-btn" onClick={() => setShowDuel(true)}><Radio size={16}/> FRIEND DUEL</button></div>
        <div className="hero-stats"><div><small>PERSONAL BEST</small><strong>{high.toLocaleString()} <i>PTS</i></strong></div><div className="stat-divider"/><div><small>OFFLINE WORD BANK</small><strong>{wordCount} <i>WORDS</i></strong></div><div className="stat-divider"/><div><small>FLIGHT STATUS</small><strong className="ready-text">READY TO DEPLOY</strong></div></div>
      </div>
      <div className="hero-visual" aria-label="Futuristic interceptor rocket in a holographic space HUD"><div className="hero-planet"/><div className="hero-ring ring-one"/><div className="hero-ring ring-two"/><div className="hero-ring ring-three"/><div className="hero-rocket"><div className="rocket-flame"/><div className="rocket-fin fin-left"/><div className="rocket-fin fin-right"/><div className="rocket-body"><div className="rocket-window"/><div className="rocket-stripe"/></div></div><div className="hero-reticle"><Crosshair size={46}/></div><div className="hud-label label-top"><i/> LOCK ACQUIRED <b>99.8%</b></div><div className="hud-label label-left">ALTITUDE <b>08,420</b><small>SECTOR 07-A</small></div><div className="hud-label label-right">THREAT SCAN <b>ACTIVE</b><small>NO HOSTILE LOCK</small></div><div className="hud-coordinates">X: 042.88 &nbsp; Y: 091.24 &nbsp; Z: 008.12</div><div className="visual-glow"/></div>
      <div className="hero-bottom"><span><Radio size={13}/> ENCRYPTED FLIGHT CHANNEL // ONLINE</span><span>DESIGNED FOR THE QUICK-FINGERED <b>✦</b></span></div>
    </section>}

    {screen === 'select' && <section className="selection-screen"><div className="section-eyebrow">MISSION CONTROL / DIFFICULTY CALIBRATION</div><h2>SELECT YOUR <em>FLIGHT PATH</em></h2><p className="section-subtitle">Choose a protocol. The sector won't defend itself.</p><div className="mode-grid">{Object.entries(MODES).map(([name, cfg], i) => <button key={name} className={`mode-card ${mode === name ? 'selected' : ''}`} onClick={() => setMode(name)}><div className="mode-card-top"><span>PROTOCOL 0{i + 1}</span><span className="mode-select-indicator">{mode === name ? '●' : '○'}</span></div><div className="mode-art">{i === 0 ? '◈' : i === 1 ? '✧' : i === 2 ? '⌁' : '∞'}</div><h3>{name.toUpperCase()}</h3><b className="mode-tag">{MODE_COPY[name][0]}</b><p>{MODE_COPY[name][1]}</p><div className="mode-card-foot"><span>{cfg.lives} HULL CELLS</span><span>{MODE_COPY[name][2]}</span></div></button>)}</div><button className="primary-btn launch-btn" onClick={() => start(mode)}><Rocket size={17}/> LAUNCH {mode.toUpperCase()} <ChevronRight size={16}/></button><button className="back-link" onClick={() => setScreen('home')}><Home size={14}/> RETURN TO HANGAR</button></section>}

    {screen === 'game' && <section className="game-screen"><div className="game-heading"><div><div className="section-eyebrow"><span className="live-dot"/> LIVE COMBAT FEED / {mode.toUpperCase()}</div><h2>SECTOR <em>DEFENCE</em></h2>{duelRole && <div className="duel-live">DUEL ROOM {roomCode} · YOU {stats.score.toLocaleString()} PTS · RIVAL {(opponent?.score || 0).toLocaleString()} PTS</div>}</div><div className="game-heading-actions"><span className="level-pill">THREAT LEVEL <b>{String(stats.level).padStart(2, '0')}</b></span><button className="pause-control" onClick={() => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); }}>⛶ FULLSCREEN</button><button className="pause-control" onClick={() => setPaused(p => !p)}>{paused ? <Play size={15}/> : <Pause size={15}/>} {paused ? 'RESUME' : 'PAUSE'}</button></div></div>
      <div className="hud-grid"><div className="hud-cell"><small><Target size={12}/> SCORE</small><strong>{stats.score.toLocaleString()}</strong></div><div className="hud-cell"><small><Zap size={12}/> DESTROYED</small><strong>{stats.kills.toString().padStart(2, '0')}</strong></div><div className="hud-cell"><small><Crosshair size={12}/> ACCURACY</small><strong>{stats.accuracy}<i>%</i></strong></div><div className="hud-cell"><small><Sparkles size={12}/> COMBO</small><strong className="cyan-value">×{stats.combo}</strong></div><div className="hud-cell"><small><Shield size={12}/> HULL INTEGRITY</small><strong className="life-value">{'◆ '.repeat(stats.lives) || '—'}</strong></div><div className="hud-cell"><small><Clock3 size={12}/> FLIGHT TIME</small><strong>{String(Math.floor(stats.time / 60)).padStart(2, '0')}:{String(stats.time % 60).padStart(2, '0')}</strong></div></div>
      <div className="arena-shell"><div className="arena-topline"><span><i/> HOLOGRAPHIC COMBAT DISPLAY <b>HCD-07</b></span><span>TRACKING: AUTO / WEAPON: ION BEAM</span></div><div className="arena"><canvas ref={canvas}/><div className="arena-corner arena-corner-left">SYS // 07<br/><b>VECTOR LOCK</b></div><div className="arena-corner arena-corner-right">WORD BANK<br/><b>{wordCount} ENTRIES</b></div>{paused && <div className="pause-overlay"><div className="pause-emblem"><Pause size={27}/></div><h2>FLIGHT <em>PAUSED</em></h2><p>Weapons safed · Simulation suspended</p><button className="primary-btn" onClick={() => setPaused(false)}><Play size={16} fill="currentColor"/> RESUME FLIGHT</button></div>}</div><div className="arena-bottomline"><span>◈ NEURAL LINK <b>CONNECTED</b></span><span>TYPE A TARGET WORD TO AUTHORIZE FIRE</span><span>FPS <b>60</b></span></div></div>
      <div className="typing-console"><div className="console-icon"><Crosshair size={19}/></div><div className="console-label"><small>WEAPON CONTROL</small><b>TARGET LOCK INPUT</b></div><input ref={input} autoFocus value={typed} onChange={e => typeWord(e.target.value)} onKeyDown={e => { if (e.key === ' ') e.preventDefault(); }} placeholder="TYPE A VISIBLE WORD TO LOCK ON..." disabled={paused} spellCheck="false" autoComplete="off"/><div className="console-hint"><Keyboard size={14}/> KEYBOARD LINK ACTIVE</div></div>
      <div className="game-footer"><span><Shield size={14}/> DON'T LET HOSTILES REACH YOUR FLIGHT DECK</span><span>ESC <b>PAUSE / RESUME</b></span><button onClick={() => { setScreen('home'); setPaused(false); }}>ABORT MISSION <span>↗</span></button></div>
    </section>}

    {screen === 'over' && final && <section className="results-screen"><div className="section-eyebrow">MISSION DEBRIEF / FLIGHT RECORDER SAVED</div><div className="result-emblem"><Trophy size={34}/></div><h1>MISSION <em>ENDED</em></h1><p className="section-subtitle">The sector has gone dark. Your performance has been recorded, pilot.</p><div className="final-score-panel"><small>FINAL SCORE</small><strong>{final.score.toLocaleString()}</strong><span>PERSONAL BEST // {high.toLocaleString()} PTS</span></div><div className="result-grid"><div><small>HOSTILES CLEARED</small><b>{final.kills}</b></div><div><small>ACCURACY</small><b>{final.accuracy}%</b></div><div><small>BEST COMBO</small><b>×{final.bestCombo}</b></div><div><small>PROTOCOL</small><b>{final.mode}</b></div></div><div className="result-actions"><button className="primary-btn" onClick={() => start(final.mode)}><RotateCcw size={16}/> REDEPLOY</button><button className="ghost-btn" onClick={() => setScreen('home')}><Home size={16}/> RETURN TO HANGAR</button></div></section>}

    {showDuel && <div className="modal-backdrop" onClick={() => setShowDuel(false)}><div className="briefing-modal duel-modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={() => setShowDuel(false)}>×</button><div className="section-eyebrow"><Radio size={12}/> MULTIPLAYER / STAGE RACE</div><h2>FRIEND <em>DUEL</em></h2><p className="section-subtitle">Create a private room code or enter your friend's code. Both pilots race through the Stages campaign independently; highest score wins.</p><button className="primary-btn duel-action" onClick={createDuelRoom}>GENERATE UNIQUE ROOM CODE</button>{roomCode && <div className="room-code-box"><small>SHARE THIS CODE WITH YOUR FRIEND</small><strong>{roomCode}</strong><button className="ghost-btn" onClick={() => navigator.clipboard?.writeText(roomCode)}>COPY CODE</button></div>}<div className="duel-divider">OR JOIN A FRIEND</div><div className="duel-join"><input value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase().slice(0,6))} placeholder="ENTER 6-CHAR CODE" maxLength={6}/><button className="ghost-btn" onClick={joinDuelRoom}>JOIN ROOM</button></div><div className={`duel-status ${duelStatus}`}>{duelStatus === 'waiting' ? 'ROOM OPEN · WAITING FOR YOUR FRIEND…' : duelStatus === 'connecting' ? 'CONNECTING TO ROOM…' : duelStatus === 'connected' ? 'RIVAL CONNECTED · READY TO LAUNCH STAGES' : duelStatus === 'error' ? 'CONNECTION FAILED · TRY A NEW ROOM CODE' : duelStatus === 'invalid' ? 'ENTER A VALID 6-CHARACTER CODE' : duelStatus === 'disconnected' ? 'RIVAL DISCONNECTED' : 'PRIVATE ROOM · NO ACCOUNT REQUIRED'}</div>{opponent && <div className="rival-card"><span>RIVAL PILOT</span><b>{opponent.done ? `FINISHED · ${Number(opponent.score || 0).toLocaleString()} PTS` : 'CONNECTED'}</b></div>}{duelStatus === 'connected' && <button className="primary-btn duel-action" onClick={() => { setShowDuel(false); setMode('Stages'); start('Stages'); }}>START STAGES COMPETITION <ChevronRight size={15}/></button>}<button className="back-link" onClick={closeDuel}>CLOSE / DISCONNECT</button><small className="duel-footnote">Uses Peer-to-Peer WebRTC signalling. Both players need an internet connection; no login is required.</small></div></div>}

    {showHelp && <div className="modal-backdrop" onClick={() => setShowHelp(false)}><div className="briefing-modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={() => setShowHelp(false)}>×</button><div className="section-eyebrow">PILOT MANUAL / QUICK START</div><h2>HOW TO <em>FLY</em></h2><div className="briefing-steps"><div><b>01</b><span><strong>SCAN THE SECTOR</strong><small>Hostile drones enter from the upper edge. Each carries a unique word.</small></span></div><div><b>02</b><span><strong>ACQUIRE TARGET</strong><small>Start typing any visible word. Matching letters illuminate its holographic tag.</small></span></div><div><b>03</b><span><strong>AUTHORIZE FIRE</strong><small>Complete the word to launch an ion projectile. Watch the target break apart.</small></span></div><div><b>04</b><span><strong>PROTECT YOUR HULL</strong><small>Build consecutive hits for score multipliers. A word never repeats during one run.</small></span></div></div><p className="briefing-note">OFFLINE WORD BANK // {wordCount} UNIQUE ENGLISH WORDS AVAILABLE</p><button className="primary-btn" onClick={() => setShowHelp(false)}>ACKNOWLEDGED <ChevronRight size={15}/></button></div></div>}

    <footer className="site-footer"><span>TYPEMASTER <b>✦</b> FLIGHT SYSTEMS</span><span>TACTICAL INTERFACE / BUILD 2.0</span><span>LOCAL SESSION · NO ACCOUNT REQUIRED</span></footer>
  </main>;
}

createRoot(document.getElementById('root')).render(<App/>);
