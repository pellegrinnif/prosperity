// Voz do "Ouvir" gerada no servidor (16 dez 2026, ideia do Fernando ao
// ouvir o reel do Post 3): em vez da voz padrão do navegador, o texto é
// lido por uma voz acolhedora gerada pelo Gemini (mesma chave gratuita
// já usada na extração/transcrição). De quebra, o "Ouvir" passa a
// funcionar em qualquer navegador (inclusive o Brave).
// Modelo: GEMINI_TTS_MODEL no .env (padrão gemini-2.5-flash-preview-tts).
// Voz: GEMINI_TTS_VOICE no .env (padrão Charon, voz masculina calma e
// informativa; outras opções do Gemini: Kore, Aoede, Puck, Fenrir, Orus).
// O Gemini devolve PCM cru (24 kHz, mono, 16 bits); aqui ele ganha o
// cabeçalho WAV para o navegador tocar direto.
const MODELO_PADRAO = 'gemini-2.5-flash-preview-tts';
const VOZ_PADRAO = 'Charon';

function ttsDisponivel() {
  return !!process.env.GEMINI_API_KEY;
}

function cabecalhoWav(tamanhoPcm, taxa = 24000) {
  const cab = Buffer.alloc(44);
  cab.write('RIFF', 0);
  cab.writeUInt32LE(36 + tamanhoPcm, 4);
  cab.write('WAVE', 8);
  cab.write('fmt ', 12);
  cab.writeUInt32LE(16, 16);
  cab.writeUInt16LE(1, 20); // PCM
  cab.writeUInt16LE(1, 22); // mono
  cab.writeUInt32LE(taxa, 24);
  cab.writeUInt32LE(taxa * 2, 28);
  cab.writeUInt16LE(2, 32);
  cab.writeUInt16LE(16, 34);
  cab.write('data', 36);
  cab.writeUInt32LE(tamanhoPcm, 40);
  return cab;
}

function pcmParaWav(pcm) {
  return Buffer.concat([cabecalhoWav(pcm.length), pcm]);
}

// Gera o áudio WAV da leitura do texto, ou null em qualquer falha
// (quem chama cai para a voz do navegador).
async function gerarAudioLeitura(texto) {
  if (!ttsDisponivel()) return null;
  const modelo = (process.env.GEMINI_TTS_MODEL || '').trim() || MODELO_PADRAO;
  const voz = (process.env.GEMINI_TTS_VOICE || '').trim() || VOZ_PADRAO;
  const controle = new AbortController();
  const tempo = setTimeout(() => controle.abort(), 30000);
  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(modelo) +
        ':generateContent?key=' + encodeURIComponent(process.env.GEMINI_API_KEY),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: 'Leia o texto a seguir em português brasileiro, com voz ' +
                'acolhedora, calma e clara, em ritmo de conversa: ' + texto,
            }],
          }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: voz } },
            },
          },
        }),
        signal: controle.signal,
      }
    );
    if (!res.ok) {
      let trecho = '';
      try { trecho = (await res.text()).slice(0, 200).replace(/\s+/g, ' '); } catch (e) { /* sem corpo */ }
      console.error('[tts] Gemini respondeu HTTP ' + res.status + ' (modelo ' + modelo + '): ' + trecho);
      return null;
    }
    const dados = await res.json();
    const parte = (dados.candidates?.[0]?.content?.parts || [])
      .find((p) => p.inlineData && p.inlineData.data);
    if (!parte) {
      console.error('[tts] Resposta sem áudio (modelo ' + modelo + ').');
      return null;
    }
    return pcmParaWav(Buffer.from(parte.inlineData.data, 'base64'));
  } catch (e) {
    console.error('[tts] Falha ao gerar áudio:', e && e.message ? e.message : e);
    return null;
  } finally {
    clearTimeout(tempo);
  }
}

module.exports = { ttsDisponivel, gerarAudioLeitura, pcmParaWav, cabecalhoWav };
