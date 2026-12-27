/**
 * cardapio-service.js
 * Módulo de Importação do Cardápio em PDF
 * Responsabilidade: ler a tabela do PDF (dias nas colunas, refeições nas faixas) e
 * transformar em refeições previstas.
 *
 * Formato esperado:
 *   - uma linha com as datas (dd/mm/aaaa), que definem as colunas;
 *   - uma faixa com o nome de cada refeição (Café da manhã, Almoço, Jantar...);
 *   - em cada coluna: quantidade, horário e, abaixo, os itens do cardápio.
 */

const CardapioService = (() => {
  'use strict';

  const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174';

  const SECTION_NAMES = {
    'cafe da manha': 'Café',
    'almoco': 'Almoço',
    'lanche': 'Lanche',
    'lanche da tarde': 'Lanche',
    'jantar': 'Jantar',
    'ceia': 'Ceia'
  };

  const DATE_REGEX = /^(\d{2})\/(\d{2})\/(\d{4})$/;
  const TIME_REGEX = /\d{1,2}[:h]\d{2}\s*(?:-|–|às|a)\s*\d{1,2}[:h]\d{2}/i;
  const NUMBER_REGEX = /^\d{1,3}(?:\.?\d{3})*$/;

  /**
   * Carrega o pdf.js só quando alguém importa um cardápio
   */
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `${PDFJS_URL}/pdf.min.js`;
      script.onload = () => {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_URL}/pdf.worker.min.js`;
        resolve(window.pdfjsLib);
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('Não foi possível carregar o leitor de PDF. Verifique a internet e tente de novo.'));
      };
      document.head.appendChild(script);
    });
  }

  /**
   * Lê o PDF e devolve as refeições previstas
   * @param {File} file
   * @returns {Promise<Array<{data: string, refeicao: string, quantidade: number, horario: string, itens: string[]}>>}
   */
  async function readPdf(file) {
    const pdfjsLib = await loadPdfJs();
    const data = new Uint8Array(await file.arrayBuffer());
    // isEvalSupported: false evita que um PDF malicioso execute código (CVE-2024-4367)
    const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;

    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      pages.push(content.items
        .filter(item => item.str && item.str.trim())
        .map(item => ({
          text: item.str,
          x: item.transform[4],
          y: item.transform[5],
          width: item.width
        })));
    }
    return parsePages(pages);
  }

  /**
   * Junta os trechos de texto que estão na mesma altura, de cima para baixo
   * @param {Array<{text: string, x: number, y: number, width: number}>} items
   */
  function groupLines(items) {
    const lines = [];
    [...items].sort((a, b) => b.y - a.y).forEach(item => {
      const line = lines[lines.length - 1];
      if (line && Math.abs(line.y - item.y) <= 2) line.items.push(item);
      else lines.push({ y: item.y, items: [item] });
    });

    lines.forEach(line => {
      line.items.sort((a, b) => a.x - b.x);
      line.text = line.items.reduce((text, item, i) => {
        const previous = line.items[i - 1];
        const hasGap = previous && item.x - (previous.x + previous.width) > 1;
        return text + (hasGap ? ' ' : '') + item.text;
      }, '').replace(/\s+/g, ' ').trim();
    });
    return lines;
  }

  function normalize(text) {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  /**
   * Descobre as colunas a partir da linha de datas
   */
  function findColumns(line) {
    const dates = line.items
      .filter(item => DATE_REGEX.test(item.text.trim()))
      .map(item => {
        const [, day, month, year] = item.text.trim().match(DATE_REGEX);
        return { data: `${year}-${month}-${day}`, center: item.x + item.width / 2 };
      });

    return dates.map((date, i) => {
      const before = i > 0 ? (date.center - dates[i - 1].center) / 2 : null;
      const after = i < dates.length - 1 ? (dates[i + 1].center - date.center) / 2 : null;
      return {
        data: date.data,
        start: date.center - (before ?? after ?? Infinity),
        end: date.center + (after ?? before ?? Infinity)
      };
    });
  }

  function parsePages(pages) {
    const result = [];
    let columns = [];
    let section = null;

    const closeSection = () => {
      if (section) result.push(...parseSection(section, columns));
      section = null;
    };

    pages.forEach(items => {
      groupLines(items).forEach(line => {
        if (line.items.some(item => DATE_REGEX.test(item.text.trim()))) {
          closeSection();
          columns = findColumns(line);
          return;
        }
        const name = SECTION_NAMES[normalize(line.text)];
        // O título ocupa a linha sozinho; exige colunas para ignorar textos do cabeçalho
        if (name && columns.length > 0) {
          closeSection();
          section = { refeicao: name, items: [] };
          return;
        }
        if (section) section.items.push(...line.items);
      });
      closeSection();
    });

    return result;
  }

  /**
   * Separa os textos de uma faixa por coluna e monta uma refeição por dia
   */
  function parseSection(section, columns) {
    return columns.map(column => {
      const cell = section.items.filter(item => {
        const center = item.x + item.width / 2;
        return center >= column.start && center < column.end;
      });

      const meal = { data: column.data, refeicao: section.refeicao, quantidade: 0, horario: '', itens: [] };
      groupLines(cell).forEach(line => {
        if (meal.itens.length === 0) {
          const time = line.text.match(TIME_REGEX);
          const rest = time ? line.text.replace(time[0], '').trim() : line.text;
          if (time) meal.horario = time[0];
          if (NUMBER_REGEX.test(rest)) meal.quantidade = Number(rest.replace(/\./g, ''));
          else if (rest) meal.itens.push(rest);
        } else {
          meal.itens.push(line.text);
        }
      });
      return meal;
    }).filter(meal => meal.quantidade > 0 || meal.itens.length > 0);
  }

  /**
   * Fluxo do botão "Importar Cardápio": lê o arquivo, confirma e grava no evento ativo
   * @param {Event} e
   */
  async function handleImport(e) {
    const input = e.target;
    const file = input.files[0];
    input.value = '';
    const event = App.getState().activeEvent;
    if (!file) return;
    if (!event) {
      UIUtils.showToast('Cadastre um evento antes de importar o cardápio.', 'error');
      return;
    }

    UIUtils.showToast('Lendo o cardápio...', 'info');
    try {
      const cardapios = await readPdf(file);
      if (cardapios.length === 0) {
        UIUtils.showToast('Não reconheci a tabela do cardápio neste PDF. Nada foi importado.', 'error');
        return;
      }

      const dates = cardapios.map(c => c.data).sort();
      const first = dates[0];
      const last = dates[dates.length - 1];
      const outside = first < event.dataInicio || last > event.dataFim;
      const message = `${cardapios.length} refeições encontradas, de ${UIUtils.formatDateBR(first)} a ${UIUtils.formatDateBR(last)}.\n\n`
        + (outside ? `Atenção: há datas fora do período do evento (${UIUtils.formatDateBR(event.dataInicio)} a ${UIUtils.formatDateBR(event.dataFim)}).\n\n` : '')
        + `Importar para "${event.nome}"? Um cardápio já importado para as mesmas refeições será substituído.`;
      if (!confirm(message)) return;

      const confirmed = await FirebaseService.saveCardapios(event.id, cardapios);
      UIUtils.showSaved(confirmed, 'Cardápio importado com sucesso!');
    } catch (err) {
      console.error('CardapioService: erro ao importar:', err);
      const message = err.code === 'permission-denied'
        ? 'O Firebase recusou a importação. Publique a versão atual do firestore.rules no console e tente de novo.'
        : err.message || 'Erro ao importar o cardápio.';
      UIUtils.showToast(message, 'error');
    }
  }

  return {
    readPdf,
    handleImport
  };
})();

window.CardapioService = CardapioService;
