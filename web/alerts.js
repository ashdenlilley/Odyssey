import { voice } from './voice.js';
import { survivalLabels } from './survival.js';
import gforce from './audio/gforce.wav';
import hull from './audio/hull.wav';
import missile from './audio/missile.wav';
import shield from './audio/shield.wav';
import { WarningMonitor } from './warnings.js';
import { icon } from './graphics.js';

const cues = { missile, shield, hull, gforce };
const labels = {
  missile: 'Incoming missile',
  shield: 'Shield break',
  hull: 'Low hull',
  gforce: 'High G-force',
};
const prefKey = 'odyssey.audio.v2';
const range = (value, min, max, fallback) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const monitor = new WarningMonitor();
let stored = {};
try {
  stored = JSON.parse(localStorage.getItem(prefKey)) || {};
} catch {}
const settings = {
  volume: range(stored.volume, 0, 100, 55),
  hull: range(stored.hull, 5, 90, 30),
  gforce: range(stored.gforce, 2, 20, 7),
  muted: Array.isArray(stored.muted) ? stored.muted.filter((id) => Object.hasOwn(cues, id)) : [],
};
let context,
  bus,
  buffers,
  generation = 0;
const playing = new Set();
let awaiting = [],
  currentCall;
import { rank } from './monitor.js';
function group(id) {
  if (Object.hasOwn(survivalLabels, id)) return 'survival';
  if (['gear', 'sink', 'pullup', 'terrain', 'clearance', 'unstable', 'prox'].includes(id)) return 'terrain';
  if (['qtready', 'calibrated', 'arrival', 'cooldown', 'interrupted'].includes(id)) return 'quantum';
  if (['shaker', 'entry', 'fuel', 'qfuel'].includes(id)) return 'flight';
  return id === 'touchdown' || Number(id) > 0 ? 'altitude' : 'systems';
}

function silence() {
  generation++;
  awaiting = [];
  currentCall = null;
  for (const source of playing) source.stop();
  playing.clear();
}
export function resetAudio() {
  monitor.reset();
  silence();
}
// Preload in the native host. Also retry resume on trusted interaction for
// browsers which suspend the audio context until a user gesture.
export function armAudio() {
  if (!window.AudioContext) return;
  if (!context) {
    context = new AudioContext({ latencyHint: 'interactive' });
    bus = context.createGain();
    bus.gain.value = settings.volume / 100;
    bus.connect(context.destination);
    buffers = Object.fromEntries(
      Object.entries({
        ...cues,
        ...Object.fromEntries(Object.entries(voice).map(([id, bytes]) => ['call-' + id, bytes])),
      }).map(([id, bytes]) => [id, context.decodeAudioData(bytes.slice().buffer).catch(() => null)]),
    );
  }
  if (context.state !== 'running') context.resume().catch(() => {});
}
for (const type of ['pointerdown', 'keydown'])
  document.addEventListener(type, armAudio, { capture: true, passive: true });

// Never stack spoken messages. An urgent call takes the channel immediately.
// Discard stale guidance, including a height passed while another cue played.
async function drain() {
  if (currentCall) return;
  const call = awaiting.shift();
  if (!call) return;
  if (performance.now() > call.expires) return drain();
  currentCall = call;
  const current = generation;
  const audio = await buffers[call.key];
  if (current !== generation) return;
  if (!audio || context.state !== 'running') {
    currentCall = null;
    return drain();
  }
  const source = context.createBufferSource();
  source.buffer = audio;
  source.connect(bus);
  playing.add(source);
  source.onended = () => {
    playing.delete(source);
    source.disconnect();
    if (current === generation) {
      currentCall = null;
      drain();
    }
  };
  source.start();
}
export function announce(id, assist, preview = false) {
  if (!buffers || !settings.volume || (!preview && settings.muted.includes(id))) return;
  const category = group(id),
    spoken = preview || !assist?.silent.includes(category);
  const key = spoken && voice[id] ? 'call-' + id : id;
  if (!buffers[key]) return;
  const priority = rank[id] ?? (category === 'altitude' ? 1 : 3);
  if (preview || priority > (currentCall?.priority ?? Infinity)) silence();
  if (!preview && priority <= 1 && currentCall?.priority > 1) return;
  if (category === 'altitude' || category === 'terrain')
    awaiting = awaiting.filter((c) => c.category !== category);
  awaiting.push({
    key,
    category,
    priority,
    expires: performance.now() + (category === 'altitude' ? 550 : category === 'terrain' ? 850 : 4600),
  });
  awaiting.sort((a, b) => b.priority - a.priority);
  awaiting.length = Math.min(awaiting.length, 4);
  drain();
}
export function processAudio(vehicle, session, assist) {
  const events = monitor.read(vehicle, session, settings);
  for (const id of events) announce(id, assist);
  return events;
}
export function audioPanel() {
  return `<div class="volume"><label for="master">Alert volume</label><input id="master" type="range" min="0" max="100" value="${settings.volume}"><output>${settings.volume}%</output></div>
    <div class="alerts">${Object.entries(labels)
      .map(([id, label]) => {
        const threshold = id === 'hull' || id === 'gforce';
        return `<div class="alert-row">
        <button data-audio="${id}" role="switch" aria-label="${label}" aria-checked="${!settings.muted.includes(id)}">${icon('sound', 26)} ${label}</button>
        ${
          threshold
            ? `<div class="threshold"><button data-adjust="${id}" data-delta="-1" aria-label="Decrease ${label}">${icon('minus', 25)}</button>
        <output>${settings[id]}${id === 'hull' ? '%' : ' G'}</output>
        <button data-adjust="${id}" data-delta="1" aria-label="Increase ${label}">${icon('plus', 25)}</button></div>`
            : `<span>${id === 'shield' ? 'Face or total · 0%' : 'MISL warning'}</span>`
        }
        <button data-listen="${id}">${icon('arrow', 23)} Test</button>
      </div>`;
      })
      .join(
        '',
      )}</div><p>Tap an alert name to mute it. Each alert sounds once when the condition starts. Test plays the cue at your selected volume.</p>`;
}
export function audioPreferences() {
  return { ...settings, muted: [...settings.muted] };
}
export function restoreAudio(prefs) {
  if (!prefs) return;
  settings.volume = range(prefs.volume, 0, 100, 55);
  settings.hull = range(prefs.hull, 5, 90, 30);
  settings.gforce = range(prefs.gforce, 2, 20, 7);
  settings.muted = (Array.isArray(prefs.muted) ? prefs.muted : []).filter((id) => Object.hasOwn(cues, id));
  if (bus) bus.gain.value = settings.volume / 100;
}
function persist() {
  document.dispatchEvent(new Event('audio-settings'));
  try {
    localStorage.setItem(prefKey, JSON.stringify(settings));
  } catch {}
}
export function bindAudio(parent, assist) {
  const volume = parent.querySelector('#master');
  volume.oninput = () => {
    settings.volume = Number(volume.value);
    volume.nextElementSibling.value = settings.volume + '%';
    if (bus) bus.gain.setTargetAtTime(settings.volume / 100, context.currentTime, 0.012);
    persist();
  };
  for (const b of parent.querySelectorAll('[data-audio],[data-listen],[data-adjust]')) {
    b.onclick = () => {
      const { audio, listen, adjust, delta } = b.dataset;
      if (listen) {
        armAudio();
        if (assist?.silent.includes('systems')) {
          silence();
          if (settings.volume) {
            awaiting.push({
              key: listen,
              priority: 1,
              expires: performance.now() + 1000,
            });
            drain();
          }
        } else announce(listen, assist, true);
        return;
      }
      if (audio) {
        const muted = settings.muted.includes(audio);
        settings.muted = muted ? settings.muted.filter((x) => x !== audio) : [...settings.muted, audio];
        b.setAttribute('aria-checked', String(muted));
        if (!muted) silence();
      }
      if (adjust) {
        const hull = adjust === 'hull';
        settings[adjust] = range(
          settings[adjust] + Number(delta) * (hull ? 5 : 1),
          hull ? 5 : 2,
          hull ? 90 : 20,
          settings[adjust],
        );
        b.parentElement.querySelector('output').value = settings[adjust] + (hull ? '%' : ' G');
      }
      persist();
    };
  }
}
