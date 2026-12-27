/**
 * ia-service.js
 * Módulo de Conferência do Cardápio por IA (Gemini, via Firebase AI Logic)
 * Responsabilidade: comparar as fotos da refeição com o cardápio previsto e listar as diferenças.
 *
 * Para ativar, no console do Firebase:
 *   1. AI Logic > Começar > Gemini Developer API (funciona no plano gratuito).
 *   2. App Check > Apps: registrar o app web com reCAPTCHA Enterprise. O App Check é
 *      obrigatório para a IA e impede que outros sites usem a cota do projeto.
 *   3. Colar a chave do site em RECAPTCHA_SITE_KEY. Ela é pública, pode ficar no código.
 * Enquanto a chave estiver vazia, o botão da IA não aparece.
 */

const IAService = (() => {
  'use strict';

  const RECAPTCHA_SITE_KEY = '';
  const MODEL = 'gemini-3.8-flash';
  const SDK_URL = 'https://www.gstatic.com/firebasejs/12.19.0';
  const MAX_PHOTOS = 8;

  const PROMPT = `Você confere se a comida servida em um acampamento corresponde ao cardápio previsto.
Compare as fotos com a lista de linhas do cardápio.

Para cada linha do cardápio que descreve comida ou bebida, informe a situação:
- "presente": aparece em alguma foto.
- "ausente": as fotos mostram claramente a comida servida e esse item não está nela, ou foi trocado por outro.
- "nao_visivel": as fotos não permitem saber (ângulo, recorte, recipiente fechado, bebida fora da foto).
Na dúvida entre "ausente" e "nao_visivel", use "nao_visivel".

Uma linha pode ter mais de um alimento ("Arroz, Feijão"): informe um item para cada alimento.
Quando a linha der alternativas ("Banana ou maçã"), basta uma delas para ser "presente".
Ignore linhas que são avisos, e não comida (ex.: "JEJUM", "RETORNO DA CORRIDA", "SOBRA").

Em "extras", liste alimentos visíveis nas fotos que não estão no cardápio. Ignore temperos, molhos de mesa, utensílios e objetos.
Responda em português do Brasil, com nomes curtos.`;

  let modelPromise = null;

  function isConfigured() {
    return Boolean(RECAPTCHA_SITE_KEY);
  }

  /**
   * Carrega o SDK da IA só no primeiro uso. Ele exige uma versão mais nova do Firebase
   * que a do restante do app, por isso roda em uma instância separada.
   */
  function getModel() {
    if (!modelPromise) {
      modelPromise = createModel().catch(err => {
        modelPromise = null; // Permite tentar de novo
        throw err;
      });
    }
    return modelPromise;
  }

  async function createModel() {
    const [{ initializeApp }, { initializeAppCheck, ReCaptchaEnterpriseProvider }, ai] = await Promise.all([
      import(`${SDK_URL}/firebase-app.js`),
      import(`${SDK_URL}/firebase-app-check.js`),
      import(`${SDK_URL}/firebase-ai.js`)
    ]);
    const { getAI, getGenerativeModel, GoogleAIBackend, Schema } = ai;

    const app = initializeApp(FirebaseService.firebaseConfig, 'ia');
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY),
      isTokenAutoRefreshEnabled: true
    });

    return getGenerativeModel(getAI(app, { backend: new GoogleAIBackend() }), {
      model: MODEL,
      systemInstruction: PROMPT,
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: Schema.object({
          properties: {
            itens: Schema.array({
              items: Schema.object({
                properties: {
                  nome: Schema.string(),
                  situacao: Schema.enumString({ enum: ['presente', 'ausente', 'nao_visivel'] })
                }
              })
            }),
            extras: Schema.array({ items: Schema.string() })
          }
        })
      }
    });
  }

  /**
   * Compara as fotos com o cardápio previsto
   * @param {string[]} itens - Linhas do cardápio
   * @param {string[]} photos - Fotos em DataURL (JPEG)
   * @returns {Promise<{ok: boolean, presentes: string[], ausentes: string[], naoVisiveis: string[], extras: string[]}>}
   */
  async function compare(itens, photos) {
    const model = await getModel();
    const result = await model.generateContent([
      `Cardápio previsto:\n${itens.map(i => `- ${i}`).join('\n')}`,
      ...photos.slice(0, MAX_PHOTOS).map(dataUrl => ({
        inlineData: { mimeType: 'image/jpeg', data: dataUrl.split(',')[1] }
      }))
    ]);

    const answer = JSON.parse(result.response.text());
    const byStatus = status => answer.itens.filter(i => i.situacao === status).map(i => i.nome);
    const ausentes = byStatus('ausente');
    return {
      ok: ausentes.length === 0 && answer.extras.length === 0,
      presentes: byStatus('presente'),
      ausentes,
      naoVisiveis: byStatus('nao_visivel'),
      extras: answer.extras
    };
  }

  return {
    isConfigured,
    compare
  };
})();

window.IAService = IAService;
