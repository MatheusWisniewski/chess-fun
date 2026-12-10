import type { PieceType } from '../../shared/types';

export type SoundCue = 'move' | 'capture' | 'castle' | 'promote' | 'check' | 'win' | 'draw' | 'tilt';

class TactileSoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  constructor() {
    try {
      this.muted = window.localStorage.getItem('hearth_crown_muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      window.localStorage.setItem('hearth_crown_muted', muted ? '1' : '0');
    } catch {
      // ignore
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!this.ctx) {
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    endFreq: number,
    durationSec: number,
    type: OscillatorType,
    gainPeak: number,
    delaySec = 0
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  private vibrate(pattern: number | number[]): void {
    if (this.muted || typeof navigator === 'undefined' || !('vibrate' in navigator)) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore unsupported
    }
  }

  public play(cue: SoundCue, piece?: PieceType): void {
    if (this.muted) return;

    switch (cue) {
      case 'move': {
        // Subtle piece-specific wood/ceramic pitch signature
        const base =
          piece === 'p' ? 280 : piece === 'n' ? 240 : piece === 'r' ? 165 : piece === 'k' ? 150 : 210;
        this.tone(base, base * 0.55, 0.085, 'triangle', 0.16);
        if (piece === 'n') {
          this.tone(310, 170, 0.07, 'triangle', 0.11, 0.075);
        }
        this.vibrate(10);
        break;
      }
      case 'capture': {
        this.tone(185, 68, 0.14, 'sawtooth', 0.15);
        this.tone(520, 290, 0.12, 'triangle', 0.12, 0.03);
        this.vibrate([18, 22, 14]);
        break;
      }
      case 'castle': {
        this.tone(210, 115, 0.09, 'triangle', 0.16, 0);
        this.tone(275, 145, 0.1, 'triangle', 0.16, 0.11);
        this.vibrate([12, 35, 16]);
        break;
      }
      case 'promote': {
        this.tone(440, 440, 0.14, 'triangle', 0.13, 0);
        this.tone(554.37, 554.37, 0.14, 'triangle', 0.14, 0.09);
        this.tone(659.25, 659.25, 0.16, 'triangle', 0.15, 0.18);
        this.tone(880, 880, 0.28, 'sine', 0.16, 0.27);
        this.vibrate([15, 25, 25]);
        break;
      }
      case 'check': {
        this.tone(620, 580, 0.12, 'sine', 0.13, 0);
        this.tone(840, 800, 0.18, 'sine', 0.13, 0.09);
        this.vibrate([20, 30, 20]);
        break;
      }
      case 'win': {
        this.tone(392, 392, 0.18, 'triangle', 0.14, 0);
        this.tone(493.88, 493.88, 0.18, 'triangle', 0.14, 0.12);
        this.tone(587.33, 587.33, 0.2, 'triangle', 0.15, 0.24);
        this.tone(783.99, 783.99, 0.42, 'sine', 0.16, 0.36);
        this.vibrate([20, 40, 30, 40, 50]);
        break;
      }
      case 'draw': {
        this.tone(392, 349.23, 0.22, 'sine', 0.12, 0);
        this.tone(329.63, 293.66, 0.28, 'sine', 0.12, 0.16);
        break;
      }
      case 'tilt': {
        this.tone(240, 360, 0.14, 'sine', 0.06, 0);
        break;
      }
    }
  }
}

export const soundEngine = new TactileSoundEngine();
