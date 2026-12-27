/**
 * ia-service.js
 * Módulo de Conferência do Cardápio por IA
 * Responsabilidade: enviar as fotos e o cardápio previsto à função do Netlify
 * (netlify/functions/conferir-cardapio.mjs), que consulta o Gemini, e transformar a
 * resposta em uma sugestão.
 */

const IAService = (() => {
  'use strict';

  const URL = '/api/conferir-cardapio';
  const TIMEOUT_MS = 65000; // Um pouco acima do limite da função, para receber o erro dela
  const MAX_PHOTOS = 8;
  const MAX_TOTAL_LENGTH = 5500000; // O Netlify aceita até 6 MB por envio

  /**
   * Compara as fotos com o cardápio previsto
   *
   * veredito:
   *   'divergente'   - falta algum item do cardápio
   *   'ok'           - todos os itens aparecem; pratos a mais são listados, mas não contam como divergência
   *   'parcial'      - nada falta, mas há itens que as fotos não mostram
   *   'inconclusivo' - nenhum item do cardápio aparece nas fotos
   *
   * @param {string[]} itens - Linhas do cardápio
   * @param {string[]} photos - Fotos em DataURL (JPEG)
   * @returns {Promise<{veredito: string, presentes: string[], ausentes: string[], naoVisiveis: string[], extras: string[], fotosUsadas: number, fotosTotal: number}>}
   */
  async function compare(itens, photos) {
    const fotos = selectPhotos(photos);
    const response = await fetch(URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${await firebase.auth().currentUser.getIdToken()}`
      },
      body: JSON.stringify({ itens, fotos }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const data = await response.json();
    if (!response.ok) {
      const err = new Error(data.error);
      err.fromServer = Boolean(data.error);
      throw err;
    }

    const byStatus = status => data.itens.filter(i => i.situacao === status).map(i => i.nome);
    const presentes = byStatus('presente');
    const ausentes = byStatus('ausente');
    const naoVisiveis = byStatus('nao_visivel');
    let veredito = 'ok';
    if (ausentes.length > 0) veredito = 'divergente';
    else if (presentes.length === 0) veredito = 'inconclusivo';
    else if (naoVisiveis.length > 0) veredito = 'parcial';

    return {
      veredito, presentes, ausentes, naoVisiveis, extras: data.extras,
      fotosUsadas: fotos.length, fotosTotal: photos.length
    };
  }

  /**
   * Primeiras fotos que cabem em um envio, em base64
   */
  function selectPhotos(photos) {
    const selected = [];
    let total = 0;
    for (const dataUrl of photos.slice(0, MAX_PHOTOS)) {
      const base64 = dataUrl.split(',')[1];
      total += base64.length;
      if (total > MAX_TOTAL_LENGTH) break;
      selected.push(base64);
    }
    return selected;
  }

  return {
    compare
  };
})();

window.IAService = IAService;
