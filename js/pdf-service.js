/**
 * pdf-service.js
 * Módulo de Geração de Relatórios em PDF
 * Responsabilidade: Formatação de páginas A4, cálculo de métricas agregadas,
 * renderização de tabelas/cards e inclusão de fotos em Base64 DataURL.
 */

const PDFService = (() => {
  'use strict';

  /**
   * Converte qualquer objeto ou URL de foto para DataURL Base64 com aspectRatio
   * @param {Object|string} photoObjOrUrl 
   * @returns {Promise<{dataUrl: string, aspectRatio: number}|null>}
   */
  async function loadPhotoAsDataUrl(photoObjOrUrl) {
    if (!photoObjOrUrl) return null;

    // 1. Objeto com dataUrl Base64 já persistido
    if (typeof photoObjOrUrl === 'object') {
      if (photoObjOrUrl.dataUrl && typeof photoObjOrUrl.dataUrl === 'string' && photoObjOrUrl.dataUrl.startsWith('data:image/')) {
        const w = Number(photoObjOrUrl.width) || 800;
        const h = Number(photoObjOrUrl.height) || 600;
        return {
          dataUrl: photoObjOrUrl.dataUrl,
          aspectRatio: h > 0 ? (w / h) : 1.33
        };
      }
    }

    const url = typeof photoObjOrUrl === 'string' ? photoObjOrUrl : (photoObjOrUrl.url || photoObjOrUrl.dataUrl || '');
    if (!url) return null;

    if (url.startsWith('data:image/')) {
      return { dataUrl: url, aspectRatio: 1.33 };
    }

    // 2. Tentar download remoto (com fallback CORS Proxy)
    return new Promise(async (resolve) => {
      const timeout = setTimeout(() => resolve(null), 6000);

      // Tentativa 1: Fetch direto
      try {
        const res = await fetch(url, { mode: 'cors' });
        if (res.ok) {
          const blob = await res.blob();
          clearTimeout(timeout);
          const reader = new FileReader();
          reader.onloadend = () => resolve({ dataUrl: reader.result, aspectRatio: 1.33 });
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
          return;
        }
      } catch (e) {
        // Falha no fetch direto, tentar proxy
      }

      // Tentativa 2: CORS Proxy
      try {
        const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
        const pRes = await fetch(proxyUrl);
        if (pRes.ok) {
          const blob = await pRes.blob();
          clearTimeout(timeout);
          const reader = new FileReader();
          reader.onloadend = () => resolve({ dataUrl: reader.result, aspectRatio: 1.33 });
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
          return;
        }
      } catch (pErr) {
        // Ignora
      }

      clearTimeout(timeout);
      resolve(null);
    });
  }

  /**
   * Gera e faz o download do relatório completo de refeições em PDF
   * @param {Object} event - Objeto do Evento
   * @param {Array} meals - Lista de refeições vinculadas
   */
  async function generateMealReportPDF(event, meals) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      alert('Biblioteca jsPDF não encontrada.');
      return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 14;
    const contentWidth = pageWidth - margin * 2;
    let cursorY = margin;

    // Pré-carregar todas as fotos em Base64 assincronamente
    const processedMeals = await Promise.all(meals.map(async (meal) => {
      const rawPhotos = Array.isArray(meal.fotos) ? meal.fotos : [];
      const validPhotos = [];

      for (const p of rawPhotos) {
        if (p) {
          const loaded = await loadPhotoAsDataUrl(p);
          if (loaded && loaded.dataUrl) {
            validPhotos.push({
              name: p.name || 'foto.jpg',
              dataUrl: loaded.dataUrl,
              aspectRatio: loaded.aspectRatio || 1.33
            });
          }
        }
      }

      return {
        ...meal,
        preloadedPhotos: validPhotos
      };
    }));

    function ensurePageSpace(heightNeeded) {
      if (cursorY + heightNeeded > pageHeight - margin - 12) {
        doc.addPage();
        cursorY = margin;
        drawPageHeaderMini();
        return true;
      }
      return false;
    }

    function drawPageHeaderMini() {
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(margin, cursorY, contentWidth, 8, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      const title = event ? event.nome : 'Todos os Eventos';
      doc.text(`Relatorio de Refeicoes | ${title}`, margin + 4, cursorY + 5.5);
      doc.setFont('helvetica', 'normal');
      doc.text(new Date().toLocaleDateString('pt-BR'), pageWidth - margin - 4, cursorY + 5.5, { align: 'right' });
      cursorY += 12;
    }

    function drawKPICard(x, y, w, h, label, value, bgRGB, textRGB) {
      doc.setFillColor(bgRGB[0], bgRGB[1], bgRGB[2]);
      doc.roundedRect(x, y, w, h, 2, 2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(textRGB[0], textRGB[1], textRGB[2]);
      doc.text(label, x + w / 2, y + 5.5, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(textRGB[0], textRGB[1], textRGB[2]);
      doc.text(String(value), x + w / 2, y + 12.5, { align: 'center' });
    }

    // CABEÇALHO PRINCIPAL DA PRIMEIRA PÁGINA
    doc.setFillColor(79, 70, 229); // Indigo 600
    doc.roundedRect(margin, cursorY, contentWidth, 24, 3, 3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text('TEENSTREET BRASIL - RELATORIO DE REFEICOES', margin + 6, cursorY + 9);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(224, 231, 255);

    const eventName = event ? event.nome : 'Geral';
    const eventDates = event && event.dataInicio
      ? ` | Periodo: ${UIUtils.formatDateBR(event.dataInicio)} ate ${UIUtils.formatDateBR(event.dataFim || event.dataInicio)}`
      : '';
    const eventLoc = event && event.local ? ` | Local: ${event.local}` : '';
    doc.text(`Evento: ${eventName}${eventDates}${eventLoc}`, margin + 6, cursorY + 16);
    doc.text(`Emitido em: ${new Date().toLocaleString('pt-BR')}`, margin + 6, cursorY + 21);

    cursorY += 28;

    // RESUMO ESTATÍSTICO / KPIs
    const totalRef = processedMeals.length;
    const totalRefeitorio = processedMeals.reduce((acc, m) => acc + (Number(m.contagemRefeitorio) || 0), 0);
    const totalGastronomia = processedMeals.reduce((acc, m) => acc + (Number(m.contagemGastronomia) || 0), 0);
    const totalDivergencia = totalGastronomia - totalRefeitorio;
    const cardapioOkCount = processedMeals.filter(m => m.cardapioOk).length;
    const pctConformidade = totalRef > 0 ? Math.round((cardapioOkCount / totalRef) * 100) : 100;

    const kpiCount = 5;
    const kpiGap = 3;
    const kpiWidth = (contentWidth - (kpiGap * (kpiCount - 1))) / kpiCount;
    const kpiHeight = 16;

    drawKPICard(margin + 0 * (kpiWidth + kpiGap), cursorY, kpiWidth, kpiHeight, 'TOTAL REFEICOES', totalRef, [238, 242, 255], [79, 70, 229]);
    drawKPICard(margin + 1 * (kpiWidth + kpiGap), cursorY, kpiWidth, kpiHeight, 'TOTAL REFEITORIO', totalRefeitorio.toLocaleString('pt-BR'), [240, 253, 244], [22, 101, 52]);
    drawKPICard(margin + 2 * (kpiWidth + kpiGap), cursorY, kpiWidth, kpiHeight, 'TOTAL GASTRONOMIA', totalGastronomia.toLocaleString('pt-BR'), [254, 243, 199], [146, 64, 14]);

    const diffLabel = totalDivergencia > 0 ? `+${totalDivergencia.toLocaleString('pt-BR')}` : totalDivergencia.toLocaleString('pt-BR');
    const diffBg = totalDivergencia === 0 ? [241, 245, 249] : (totalDivergencia > 0 ? [254, 242, 242] : [239, 246, 255]);
    const diffColor = totalDivergencia === 0 ? [71, 85, 105] : (totalDivergencia > 0 ? [153, 27, 27] : [30, 64, 175]);
    drawKPICard(margin + 3 * (kpiWidth + kpiGap), cursorY, kpiWidth, kpiHeight, 'DIVERGENCIA TOTAL', diffLabel, diffBg, diffColor);

    drawKPICard(margin + 4 * (kpiWidth + kpiGap), cursorY, kpiWidth, kpiHeight, 'CARDAPIO CONFORME', `${pctConformidade}%`, [220, 252, 231], [22, 101, 52]);

    cursorY += kpiHeight + 8;

    if (processedMeals.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(100, 116, 139);
      doc.text('Nenhum registro de refeicao encontrado para este evento.', margin, cursorY + 10);
      doc.save(`Relatorio_Refeicoes_${(eventName || 'Evento').replace(/\s+/g, '_')}.pdf`);
      return;
    }

    // AGRUPAMENTO CRONOLÓGICO POR DATA
    const mealsByDate = {};
    processedMeals.forEach(m => {
      const dateKey = m.data || 'Sem Data';
      if (!mealsByDate[dateKey]) mealsByDate[dateKey] = [];
      mealsByDate[dateKey].push(m);
    });

    const sortedDates = Object.keys(mealsByDate).sort();

    sortedDates.forEach((dateKey) => {
      const dateMeals = mealsByDate[dateKey];
      const weekday = UIUtils.getWeekdayBR(dateKey);
      const dateFormatted = UIUtils.formatDateBR(dateKey);

      ensurePageSpace(20);

      // CABEÇALHO DO DIA
      doc.setFillColor(30, 41, 59); // Slate 800
      doc.roundedRect(margin, cursorY, contentWidth, 7, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(255, 255, 255);
      const dayHeaderStr = `DATA: ${weekday ? weekday.toUpperCase() + ' - ' : ''}${dateFormatted} (${dateMeals.length} refeicao${dateMeals.length > 1 ? 'oes' : ''})`;
      doc.text(dayHeaderStr, margin + 4, cursorY + 4.8);
      cursorY += 9;

      // ITERAÇÃO DAS REFEIÇÕES DO DIA
      dateMeals.forEach(meal => {
        const photos = meal.preloadedPhotos || [];
        const hasPhotos = photos.length > 0;
        const photoThumbHeight = hasPhotos ? 36 : 0;
        const notesHeight = meal.anotacoes ? 8 : 0;
        const baseCardHeight = 22 + notesHeight + photoThumbHeight;

        ensurePageSpace(baseCardHeight + 4);

        const cardY = cursorY;

        // Fundo do Card
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240); // Slate 200
        doc.roundedRect(margin, cardY, contentWidth, baseCardHeight, 2, 2, 'FD');

        // Borda colorida à esquerda
        const mealColor = UIUtils.getMealColorRGB(meal.refeicao);
        doc.setFillColor(mealColor[0], mealColor[1], mealColor[2]);
        doc.roundedRect(margin, cardY, 3, baseCardHeight, 1, 1, 'F');

        // Título da Refeição
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(mealColor[0], mealColor[1], mealColor[2]);
        doc.text((meal.refeicao || 'Refeicao').toUpperCase(), margin + 6, cardY + 6);

        // Badge de Cardápio Conforme / Divergente
        if (meal.cardapioOk) {
          doc.setFillColor(220, 252, 231);
          doc.roundedRect(margin + 50, cardY + 2.5, 34, 4.5, 1, 1, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.5);
          doc.setTextColor(22, 101, 52);
          doc.text('Cardapio Conforme', margin + 67, cardY + 5.7, { align: 'center' });
        } else {
          doc.setFillColor(254, 226, 226);
          doc.roundedRect(margin + 50, cardY + 2.5, 34, 4.5, 1, 1, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.5);
          doc.setTextColor(153, 27, 27);
          doc.text('Cardapio Divergente', margin + 67, cardY + 5.7, { align: 'center' });
        }

        // Métricas de Contagem
        const refCount = Number(meal.contagemRefeitorio) || 0;
        const gastroCount = Number(meal.contagemGastronomia) || 0;
        const diff = gastroCount - refCount;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(71, 85, 105);

        const metricY = cardY + 12;
        doc.text(`Refeitorio: `, margin + 6, metricY);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(`${refCount.toLocaleString('pt-BR')}`, margin + 22, metricY);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        doc.text(`Gastronomia: `, margin + 55, metricY);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(`${gastroCount.toLocaleString('pt-BR')}`, margin + 74, metricY);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        doc.text(`Variacao: `, margin + 110, metricY);
        doc.setFont('helvetica', 'bold');
        if (diff > 0) {
          doc.setTextColor(185, 28, 28);
          doc.text(`+${diff.toLocaleString('pt-BR')}`, margin + 125, metricY);
        } else if (diff < 0) {
          doc.setTextColor(30, 64, 175);
          doc.text(`${diff.toLocaleString('pt-BR')}`, margin + 125, metricY);
        } else {
          doc.setTextColor(71, 85, 105);
          doc.text(`0`, margin + 125, metricY);
        }

        // Observações
        let nextY = cardY + 18;
        if (meal.anotacoes) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(7.5);
          doc.setTextColor(100, 116, 139);
          const safeNotes = String(meal.anotacoes).replace(/[\r\n]+/g, ' ');
          doc.text(`Obs: ${safeNotes.substring(0, 110)}${safeNotes.length > 110 ? '...' : ''}`, margin + 6, nextY);
          nextY += 7;
        }

        // FOTOS ANEXADAS (Renderização Base64 instantânea)
        if (hasPhotos) {
          const maxPhotosRow = 4;
          const photoThumbWidth = (contentWidth - 12 - (maxPhotosRow - 1) * 3) / maxPhotosRow;
          const thumbHeight = 32;

          photos.slice(0, 4).forEach((p, pIdx) => {
            const photoX = margin + 6 + pIdx * (photoThumbWidth + 3);
            const photoY = nextY;

            try {
              if (p.dataUrl) {
                doc.addImage(p.dataUrl, 'JPEG', photoX, photoY, photoThumbWidth, thumbHeight, undefined, 'FAST');
                doc.setDrawColor(203, 213, 225);
                doc.rect(photoX, photoY, photoThumbWidth, thumbHeight, 'S');
              }
            } catch (imgErr) {
              console.warn('Erro ao inserir foto no PDF:', imgErr);
              doc.setFillColor(241, 245, 249);
              doc.rect(photoX, photoY, photoThumbWidth, thumbHeight, 'F');
              doc.setFont('helvetica', 'normal');
              doc.setFontSize(6);
              doc.setTextColor(148, 163, 184);
              doc.text('Foto indisponivel', photoX + photoThumbWidth / 2, photoY + thumbHeight / 2, { align: 'center' });
            }
          });
        }

        cursorY += baseCardHeight + 3;
      });

      cursorY += 3;
    });

    // NUMERAÇÃO DE PÁGINAS NO RODAPÉ
    const pageCount = doc.internal.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.text(
        `TeenStreet Brasil - Sistema de Controle de Refeicoes | Pagina ${i} de ${pageCount}`,
        pageWidth / 2,
        pageHeight - 6,
        { align: 'center' }
      );
    }

    const safeFileName = (eventName || 'Evento').replace(/[^a-zA-Z0-9_-]/g, '_');
    doc.save(`Relatorio_Refeicoes_${safeFileName}_${new Date().toISOString().split('T')[0]}.pdf`);
  }

  return {
    loadPhotoAsDataUrl,
    generateMealReportPDF
  };
})();

// Disponibilização global e alias legado
window.PDFService = PDFService;
window.MealReportPDF = PDFService;
