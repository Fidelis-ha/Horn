import type { CombatEvent } from './types';

// 100% procedural Web Audio medieval soundscape (zero external audio files / zero 404s).

class BattleAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastEventTime: Record<string, number> = {};

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public playEvents(events: CombatEvent[]): void {
    if (this.muted || events.length === 0) return;
    const now = performance.now();

    for (const ev of events) {
      const minGap =
        ev.kind === 'clash'
          ? 95
          : ev.kind === 'volley_arrow' || ev.kind === 'volley_javelin'
            ? 140
            : ev.kind === 'kill'
              ? 180
              : 60;

      const last = this.lastEventTime[ev.kind] ?? 0;
      if (now - last < minGap) continue;
      this.lastEventTime[ev.kind] = now;

      switch (ev.kind) {
        case 'horn':
          this.playWarHorn();
          break;
        case 'rally':
          this.playRallyHorn();
          break;
        case 'sync_horn':
          this.playSyncHorn();
          break;
        case 'messenger':
          this.playDrumTap(1.45);
          break;
        case 'commander_fall':
          this.playRoutHorn();
          this.playChargeImpact();
          break;
        case 'friendly_fire':
          this.playWoodThud(1.35);
          break;
        case 'rout':
          this.playRoutHorn();
          break;
        case 'initiative':
          this.playDrumTap(1.32);
          break;
        case 'place':
          this.playWoodThud(0.9 + Math.random() * 0.2);
          break;
        case 'order':
          this.playDrumTap(1.0 + Math.random() * 0.12);
          break;
        case 'clash':
          this.playSteelClash(ev.intensity);
          break;
        case 'charge_impact':
          this.playChargeImpact();
          break;
        case 'volley_arrow':
          this.playBowTwang();
          break;
        case 'volley_javelin':
          this.playJavelinWhoosh();
          break;
        case 'stake_hit':
          this.playWoodThud(0.65);
          break;
        case 'victory':
          this.playFanfare(true);
          break;
        case 'defeat':
          this.playFanfare(false);
          break;
        default:
          break;
      }
    }
  }

  private playSyncHorn(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [220.0, 293.66, 440.0];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      const start = t + idx * 0.11;
      const dur = idx === 2 ? 0.72 : 0.15;
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1020, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    });
  }

  private playRallyHorn(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [196.0, 293.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      const start = t + idx * 0.16;
      const dur = idx === 1 ? 0.65 : 0.2;
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(860, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.13, start + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    });
  }

  private playRoutHorn(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(165, t);
    osc.frequency.exponentialRampToValueAtTime(102, t + 0.52);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.56);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.6);
  }

  private playWarHorn(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(146.8, t); // D3
    osc1.frequency.linearRampToValueAtTime(155.5, t + 0.12);
    osc1.frequency.linearRampToValueAtTime(146.8, t + 1.15);
    osc2.frequency.setValueAtTime(220.0, t); // A3 fifth

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, t);
    filter.frequency.exponentialRampToValueAtTime(920, t + 0.35);
    filter.frequency.exponentialRampToValueAtTime(340, t + 1.25);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.14, t + 0.18);
    gain.gain.setValueAtTime(0.12, t + 0.85);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.35);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + 1.4);
    osc2.stop(t + 1.4);
  }

  private playWoodThud(pitch: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(55 * pitch, t + 0.12);
    gain.gain.setValueAtTime(0.14, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  private playDrumTap(pitch: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.16);
    gain.gain.setValueAtTime(0.16, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  private playSteelClash(intensity: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const pitch = 0.88 + Math.random() * 0.26;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(1480 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(720 * pitch, t + 0.09);
    osc2.frequency.setValueAtTime(2210 * pitch, t);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800 * pitch, t);
    filter.Q.setValueAtTime(3.2, t);

    const vol = Math.min(0.08, 0.045 * intensity);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + 0.12);
    osc2.stop(t + 0.12);
  }

  private playChargeImpact(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.26);
    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.3);
    this.playSteelClash(1.4);
  }

  private playBowTwang(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const pitch = 0.92 + Math.random() * 0.18;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(390 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(175 * pitch, t + 0.08);
    gain.gain.setValueAtTime(0.045, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  private playJavelinWhoosh(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(190, t + 0.11);
    gain.gain.setValueAtTime(0.04, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  private playFanfare(victory: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = victory ? [293.66, 369.99, 440.0, 587.33] : [220.0, 196.0, 174.61, 146.83];
    const t0 = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      const start = t0 + i * 0.18;
      const dur = i === notes.length - 1 ? 0.85 : 0.24;
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(950, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    });
  }
}

export const battleAudio = new BattleAudioEngine();
