/**
 * ia-service.js
 * Módulo de Conferência do Cardápio por IA
 * Responsabilidade: enviar as fotos e o cardápio previsto à função conferirCardapio
 * (functions/index.js), que consulta o Gemini, e transformar a resposta em uma sugestão.
 */

const IAService = (() => {
  'use strict';

  const REGION = 'southamerica-east1';
  const TIMEOUT_MS = 95000; // Um pouco acima do limite da função, para receber o erro dela
  const MAX_PHOTOS = 8;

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
   * @returns {Promise<{veredito: string, presentes: string[], ausentes: string[], naoVisiveis: string[], extras: string[]}>}
   */
  async function compare(itens, photos) {
    const conferirCardapio = firebase.app().functions(REGION)
      .httpsCallable('conferirCardapio', { timeout: TIMEOUT_MS });
    const { data } = await conferirCardapio({
      itens,
      fotos: photos.slice(0, MAX_PHOTOS).map(dataUrl => dataUrl.split(',')[1])
    });

    const byStatus = status => data.itens.filter(i => i.situacao === status).map(i => i.nome);
    const presentes = byStatus('presente');
    const ausentes = byStatus('ausente');
    const naoVisiveis = byStatus('nao_visivel');
    let veredito = 'ok';
    if (ausentes.length > 0) veredito = 'divergente';
    else if (presentes.length === 0) veredito = 'inconclusivo';
    else if (naoVisiveis.length > 0) veredito = 'parcial';

    return { veredito, presentes, ausentes, naoVisiveis, extras: data.extras };
  }

  return {
    compare
  };
})();

window.IAService = IAService;
