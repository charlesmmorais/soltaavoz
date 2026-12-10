// Detecção de altura da voz pelo algoritmo YIN (de Cheveigné e Kawahara, 2002).
export function detectPitch(buf, sampleRate, { minHz = 70, maxHz = 1100, threshold = 0.15 } = {}) {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  const rms = Math.sqrt(sum / buf.length);
  if (rms < 0.004) return { hz: null, rms, clarity: 0 };
  const maxTau = Math.min(Math.floor(sampleRate / minHz), buf.length >> 1);
  const minTau = Math.max(2, Math.floor(sampleRate / maxHz));
  const size = buf.length - maxTau - 1;
  const d = new Float32Array(maxTau + 2);
  for (let tau = 1; tau <= maxTau + 1; tau++) {
    let s = 0;
    for (let i = 0; i < size; i++) { const x = buf[i] - buf[i + tau]; s += x * x; }
    d[tau] = s;
  }
  // Diferença normalizada cumulativa.
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau < d.length; tau++) { running += d[tau]; d[tau] = running ? (d[tau] * tau) / running : 1; }
  let tau = -1;
  for (let t = minTau; t <= maxTau; t++) {
    if (d[t] < threshold) { while (t + 1 <= maxTau && d[t + 1] < d[t]) t++; tau = t; break; }
  }
  if (tau < 0) return { hz: null, rms, clarity: 0 };
  const a = d[tau - 1], b = d[tau], c = d[tau + 1];
  const den = a - 2 * b + c;
  const shift = den ? (a - c) / (2 * den) : 0;
  return { hz: sampleRate / (tau + (Math.abs(shift) < 1 ? shift : 0)), rms, clarity: 1 - b };
}
