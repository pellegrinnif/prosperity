const assert = require('assert');
const { pcmParaWav, cabecalhoWav } = require('../src/utils/tts');

const pcm = Buffer.alloc(48000); // 1s de silêncio a 24 kHz mono 16 bits
const wav = pcmParaWav(pcm);
assert.strictEqual(wav.length, 44 + pcm.length);
assert.strictEqual(wav.toString('ascii', 0, 4), 'RIFF');
assert.strictEqual(wav.toString('ascii', 8, 12), 'WAVE');
assert.strictEqual(wav.readUInt32LE(24), 24000);
assert.strictEqual(wav.readUInt32LE(40), pcm.length);
assert.strictEqual(cabecalhoWav(0).length, 44);
console.log('Teste TTS OK: PCM do Gemini vira WAV tocável no navegador.');
