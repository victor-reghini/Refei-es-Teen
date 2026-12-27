/**
 * meals-controller.js
 * Módulo de Controle e Renderização de Refeições
 * Responsabilidade: Gerenciar a interface de refeições registradas e previstas, agrupamento
 * cronológico por dia, indicadores (KPIs), filtros, fotos, conferência do cardápio e CRUD.
 */

const MealsController = (() => {
  'use strict';

  // Fotos no formulário: { saved: <foto do registro> } ou { fresh: <retorno de preparePhoto> }
  let pendingPhotos = [];
  // Registro como estava ao abrir a edição; null em uma nova refeição
  let editingMeal = null;
  // Último valor de "Total Contratado" preenchido a partir do cardápio previsto
  let suggestedContracted = '';

  const MAX_PHOTOS = 15;

  // ==========================================
  // CARDÁPIO PREVISTO
  // ==========================================

  function slotKey(item) {
    const order = FirebaseService.getMealOrder(item.refeicao);
    return `${item.data}|${order === 99 ? item.refeicao : order}`;
  }

  function findCardapio(data, refeicao) {
    const key = slotKey({ data, refeicao });
    return App.getState().cardapios.find(c => slotKey(c) === key) || null;
  }

  /**
   * Total contratado do registro ou, se vazio, a quantidade do cardápio previsto
   */
  function getContracted(meal, cardapio) {
    return Number(meal.totalContratado) || (cardapio ? cardapio.quantidade : 0);
  }

  /**
   * Refeições prontas para o relatório, com o total contratado do cardápio
   * @param {Array} meals
   * @param {Array} cardapios
   */
  function withContracted(meals, cardapios) {
    const bySlot = new Map(cardapios.map(c => [slotKey(c), c]));
    return meals.map(m => ({ ...m, totalContratado: getContracted(m, bySlot.get(slotKey(m))) }));
  }

  function renderCardapioText(cardapio) {
    return `
      <div class="cardapio-box">
        <div class="cardapio-title">Cardápio previsto${cardapio.horario ? ` · ${UIUtils.escapeHtml(cardapio.horario)}` : ''}</div>
        <ul>${cardapio.itens.map(i => `<li>${UIUtils.escapeHtml(i)}</li>`).join('')}</ul>
      </div>
    `;
  }

  // ==========================================
  // LISTAGEM
  // ==========================================

  /**
   * Renderiza refeições registradas e previstas, em ordem cronológica e agrupadas por data
   * @param {Array} meals
   * @param {Array} cardapios
   */
  function render(meals, cardapios) {
    const container = document.getElementById('meals-container');
    const bySlot = new Map(cardapios.map(c => [slotKey(c), c]));
    const registered = new Set(meals.map(slotKey));

    const entries = [
      ...meals.map(meal => ({ data: meal.data, refeicao: meal.refeicao, meal, cardapio: bySlot.get(slotKey(meal)) })),
      ...cardapios.filter(c => !registered.has(slotKey(c))).map(c => ({ data: c.data, refeicao: c.refeicao, cardapio: c }))
    ].sort((a, b) => a.data.localeCompare(b.data)
      || FirebaseService.getMealOrder(a.refeicao) - FirebaseService.getMealOrder(b.refeicao));

    if (entries.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🍽️</div>
          <h4>Nenhuma refeição registrada</h4>
          <p>Nenhum registro para este evento ou filtro. Toque no botão abaixo para adicionar uma refeição.</p>
          <button class="btn btn-primary" onclick="MealsController.openNewModal()">➕ Nova Refeição</button>
        </div>
      `;
      return;
    }

    const byDate = new Map();
    entries.forEach(entry => {
      if (!byDate.has(entry.data)) byDate.set(entry.data, []);
      byDate.get(entry.data).push(entry);
    });

    container.innerHTML = [...byDate].map(([date, items]) => {
      const count = items.filter(i => i.meal).length;
      return `
        <div class="date-group">
          <div class="date-header">
            <span>📅</span>
            <h3>${UIUtils.getWeekdayBR(date)}, ${UIUtils.formatDateBR(date)}</h3>
            <span class="date-count">(${count} ${count === 1 ? 'refeição' : 'refeições'})</span>
          </div>
          <div class="meals-list">
            ${items.map(i => (i.meal ? renderMealCard(i.meal, i.cardapio) : renderPlannedCard(i.cardapio))).join('')}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderMealPill(refeicao) {
    const color = UIUtils.getMealColorHex(refeicao);
    return `
      <span class="meal-type-pill" style="background: ${color}18; color: ${color};">
        ${UIUtils.getMealIcon(refeicao)} ${UIUtils.escapeHtml(refeicao)}
      </span>
    `;
  }

  /**
   * Card de uma refeição do cardápio que ainda não foi registrada
   */
  function renderPlannedCard(cardapio) {
    return `
      <div class="meal-card meal-card-planned" style="border-left-color: ${UIUtils.getMealColorHex(cardapio.refeicao)};">
        <div class="meal-card-top">
          <div class="meal-title-wrap">
            ${renderMealPill(cardapio.refeicao)}
            <span class="event-badge badge-inactive">Prevista: ${cardapio.quantidade.toLocaleString('pt-BR')}</span>
          </div>
          <div class="meal-card-buttons">
            <button class="btn btn-primary btn-sm" onclick="MealsController.openFromCardapio('${cardapio.id}')">Registrar</button>
            <button class="btn btn-secondary btn-sm" onclick="MealsController.handleDeleteCardapio('${cardapio.id}')" title="Remover do cardápio">🗑️</button>
          </div>
        </div>
        ${renderCardapioText(cardapio)}
      </div>
    `;
  }

  function renderMealCard(meal, cardapio) {
    const refCount = Number(meal.contagemRefeitorio) || 0;
    const gastroCount = Number(meal.contagemGastronomia) || 0;
    const photos = Array.isArray(meal.fotos) ? meal.fotos : [];
    const isPending = meal.pendente || photos.some(p => !p.url);

    return `
      <div class="meal-card" style="border-left-color: ${UIUtils.getMealColorHex(meal.refeicao)};">
        <div class="meal-card-top">
          <div class="meal-title-wrap">
            ${renderMealPill(meal.refeicao)}
            ${meal.cardapioOk
              ? '<span class="event-badge badge-active">✔ OK</span>'
              : '<span class="event-badge badge-divergent">✖ Divergente</span>'}
            ${isPending ? '<span class="event-badge badge-pending">⏳ Aguardando envio</span>' : ''}
          </div>
          <div class="meal-card-buttons">
            <button class="btn btn-secondary btn-sm" onclick="MealsController.openEditModal('${meal.id}')" title="Editar">✏️</button>
            <button class="btn btn-danger btn-sm" onclick="MealsController.handleDelete('${meal.id}')" title="Excluir">🗑️</button>
          </div>
        </div>

        <div class="meal-metrics-row">
          <div class="metric-item">
            <span class="metric-label">Refeitório</span>
            <span class="metric-value">${refCount.toLocaleString('pt-BR')}</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">Gastronomia</span>
            <span class="metric-value">${gastroCount.toLocaleString('pt-BR')}</span>
          </div>
          ${renderTotalMetric(refCount + gastroCount, getContracted(meal, cardapio))}
        </div>

        ${meal.anotacoes ? `<div class="meal-notes"><strong>Obs:</strong> ${UIUtils.escapeHtml(meal.anotacoes)}</div>` : ''}
        ${cardapio ? renderCardapioText(cardapio) : ''}

        ${photos.length > 0 ? `
          <div>
            <div class="photos-title">Fotos (${photos.length})</div>
            <div class="photo-gallery">
              ${photos.map((p, i) => `
                <img src="${p.dataUrl || p.url}" class="photo-thumb" alt="Foto da refeição" onclick="MealsController.openPhoto('${meal.id}', ${i})" loading="lazy">
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${renderAuthorship(meal)}
      </div>
    `;
  }

  function renderTotalMetric(served, contracted) {
    if (contracted <= 0) {
      return `
        <div class="metric-item">
          <span class="metric-label">Total Servido</span>
          <span class="metric-value">${served.toLocaleString('pt-BR')}</span>
        </div>
      `;
    }

    const pct = Math.round((served / contracted) * 100);
    let pctClass = 'pct-pill';
    if (pct >= 90 && pct <= 110) pctClass += ' pct-pill-ok';
    else if (pct > 110) pctClass += ' pct-pill-warn';
    return `
      <div class="metric-item">
        <span class="metric-label">% Contratado</span>
        <div style="display:flex;flex-direction:column;align-items:center;">
          <span class="${pctClass}">${pct}%</span>
          <span style="font-size:0.65rem;color:var(--slate-500);margin-top:1px;">${served.toLocaleString('pt-BR')} / ${contracted.toLocaleString('pt-BR')}</span>
        </div>
      </div>
    `;
  }

  /**
   * Quem preencheu e quem alterou por último. Registros antigos não têm autoria.
   */
  function renderAuthorship(meal) {
    const describe = (label, name, email, at) =>
      `<span title="${UIUtils.escapeHtml(email)}">${label} por ${UIUtils.escapeHtml(name)} em ${UIUtils.formatDateTimeBR(at)}</span>`;

    const parts = [];
    if (meal.criadoPor) parts.push(describe('Preenchido', meal.criadoPorNome, meal.criadoPor, meal.criadoEm));
    if (meal.atualizadoPor && meal.atualizadoEm !== meal.criadoEm) {
      parts.push(describe('Alterado', meal.atualizadoPorNome, meal.atualizadoPor, meal.atualizadoEm));
    }
    return parts.length > 0 ? `<div class="meal-authorship">${parts.join('')}</div>` : '';
  }

  function openPhoto(mealId, index) {
    const photo = App.getState().meals.find(m => m.id === mealId).fotos[index];
    UIUtils.openLightbox(photo.url, photo.dataUrl);
  }

  /**
   * Atualiza os cartões de indicadores (KPIs)
   * @param {Array} list 
   */
  function updateKPIs(list = []) {
    const totalRef = list.length;
    const refCount = list.reduce((sum, m) => sum + (Number(m.contagemRefeitorio) || 0), 0);
    const gastroCount = list.reduce((sum, m) => sum + (Number(m.contagemGastronomia) || 0), 0);
    const cardapioOkCount = list.filter(m => m.cardapioOk).length;
    const pct = totalRef > 0 ? Math.round((cardapioOkCount / totalRef) * 100) : 100;

    const elTotalMeals = document.getElementById('kpi-total-meals');
    const elTotalRef = document.getElementById('kpi-total-refeitorio');
    const elTotalGastro = document.getElementById('kpi-total-gastro');
    const elPct = document.getElementById('kpi-conformidade');

    if (elTotalMeals) elTotalMeals.textContent = totalRef;
    if (elTotalRef) elTotalRef.textContent = refCount.toLocaleString('pt-BR');
    if (elTotalGastro) elTotalGastro.textContent = gastroCount.toLocaleString('pt-BR');
    if (elPct) elPct.textContent = `${pct}%`;
  }

  // ==========================================
  // FORMULÁRIO
  // ==========================================

  /**
   * Abre o modal de nova refeição
   * @param {{data?: string, refeicao?: string}} preset - Valores vindos do cardápio previsto
   */
  function openNewModal(preset = {}) {
    const { activeEvent } = App.getState();
    editingMeal = null;
    pendingPhotos = [];
    document.getElementById('modal-meal-title').textContent = 'Novo Registro de Refeição';
    document.getElementById('meal-form').reset();

    if (activeEvent) document.getElementById('meal-event-id').value = activeEvent.id;
    document.getElementById('meal-date').value = preset.data || UIUtils.getLocalDateISO();
    document.getElementById('meal-type').value = preset.refeicao || 'Almoço';

    openModal();
  }

  function openFromCardapio(cardapioId) {
    openNewModal(App.getState().cardapios.find(c => c.id === cardapioId));
  }

  /**
   * Abre o modal de edição preenchido com os dados da refeição
   * @param {string} mealId
   */
  function openEditModal(mealId) {
    const meal = App.getState().meals.find(m => m.id === mealId);
    editingMeal = meal;
    pendingPhotos = (meal.fotos || []).map(photo => ({ saved: photo }));
    document.getElementById('modal-meal-title').textContent = 'Editar Registro de Refeição';
    document.getElementById('meal-event-id').value = meal.eventoId;
    document.getElementById('meal-date').value = meal.data;
    document.getElementById('meal-type').value = meal.refeicao;
    document.getElementById('meal-count-ref').value = meal.contagemRefeitorio;
    document.getElementById('meal-count-gastro').value = meal.contagemGastronomia;
    document.getElementById('meal-contracted').value = meal.totalContratado || '';
    document.getElementById('meal-cardapio-ok').checked = meal.cardapioOk;
    document.getElementById('meal-notes').value = meal.anotacoes;

    openModal();
  }

  function openModal() {
    suggestedContracted = '';
    document.getElementById('meal-gallery-input').value = '';
    document.getElementById('meal-camera-input').value = '';
    clearComparison();
    renderPreviewPhotos();
    updateFormCardapio();
    UIUtils.openModal('modal-meal');
  }

  /**
   * Cardápio da data e refeição escolhidas no formulário
   */
  function getFormCardapio() {
    const { activeEvent } = App.getState();
    if (!activeEvent || document.getElementById('meal-event-id').value !== activeEvent.id) return null;
    return findCardapio(document.getElementById('meal-date').value, document.getElementById('meal-type').value);
  }

  /**
   * Mostra o cardápio previsto no formulário e sugere o total contratado
   */
  function updateFormCardapio() {
    const cardapio = getFormCardapio();
    document.getElementById('meal-cardapio-preview').innerHTML = cardapio ? renderCardapioText(cardapio) : '';

    // Não sobrescreve um valor digitado pela pessoa
    const input = document.getElementById('meal-contracted');
    if (input.value === suggestedContracted) {
      suggestedContracted = cardapio && cardapio.quantidade ? String(cardapio.quantidade) : '';
      input.value = suggestedContracted;
    }
    updateCompareButton();
  }

  /**
   * Data, refeição ou evento mudou no formulário
   */
  function handleSlotChange() {
    clearComparison();
    updateFormCardapio();
  }

  /**
   * Processa fotos selecionadas através do input file ou câmera
   * @param {Event} event 
   */
  async function handlePhotoSelection(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;

    const room = MAX_PHOTOS - pendingPhotos.length;
    if (files.length > room) {
      UIUtils.showToast(`Cada refeição aceita até ${MAX_PHOTOS} fotos.`, 'error');
    }

    const gallery = document.getElementById('meal-photos-preview-gallery');
    gallery.insertAdjacentHTML('beforeend', '<span class="photo-loading">⏳ Processando foto(s)...</span>');

    for (const file of files.slice(0, room)) {
      try {
        pendingPhotos.push({ fresh: await FirebaseService.preparePhoto(file) });
      } catch (err) {
        console.error('MealsController: erro ao processar imagem:', err);
        UIUtils.showToast(`Não foi possível usar a foto ${file.name}.`, 'error');
      }
    }

    clearComparison();
    renderPreviewPhotos();
  }

  /**
   * Remove uma foto da lista pendente
   * @param {number} index 
   */
  function removePhoto(index) {
    pendingPhotos.splice(index, 1);
    clearComparison();
    renderPreviewPhotos();
  }

  /**
   * Renderiza as miniaturas de pré-visualização no modal
   */
  function renderPreviewPhotos() {
    const gallery = document.getElementById('meal-photos-preview-gallery');
    updateCompareButton();

    if (pendingPhotos.length === 0) {
      gallery.innerHTML = '<span style="font-size:0.78rem;color:var(--slate-400);">Nenhuma foto anexada.</span>';
      return;
    }

    gallery.innerHTML = pendingPhotos.map(({ saved, fresh }, idx) => `
      <div class="photo-preview-item">
        <img src="${fresh ? fresh.dataUrl : saved.dataUrl || saved.url}" class="photo-thumb" alt="Preview">
        <button type="button" class="remove-photo-btn" onclick="MealsController.removePhoto(${idx})">&times;</button>
      </div>
    `).join('');
  }

  // ==========================================
  // CONFERÊNCIA POR IA
  // ==========================================

  let comparison = null;
  // Muda sempre que o formulário muda, para descartar respostas que chegarem atrasadas
  let comparisonRun = 0;

  function clearComparison() {
    comparison = null;
    comparisonRun += 1;
    document.getElementById('meal-ia-result').innerHTML = '';
  }

  function updateCompareButton() {
    const cardapio = getFormCardapio();
    document.getElementById('btn-compare-ia').disabled = !cardapio || pendingPhotos.length === 0;
    document.getElementById('meal-ia-hint').textContent = cardapio
      ? 'Compara as fotos com o cardápio previsto e sugere OK ou Divergente. As fotos são enviadas ao Google: mostre só a comida, sem rostos nem crachás.'
      : 'Disponível quando houver um cardápio importado para esta data e refeição.';
  }

  async function handleCompare() {
    const btn = document.getElementById('btn-compare-ia');
    if (!navigator.onLine) {
      UIUtils.showToast('A conferência por IA precisa de internet.', 'error');
      return;
    }

    clearComparison();
    const run = comparisonRun;
    btn.disabled = true;
    btn.textContent = '🤖 Conferindo...';
    try {
      const photos = pendingPhotos
        .map(({ saved, fresh }) => (fresh ? fresh.fullDataUrl : saved.dataUrl))
        .filter(dataUrl => dataUrl && dataUrl.startsWith('data:'));
      const result = await IAService.compare(getFormCardapio().itens, photos);
      if (run !== comparisonRun) return;
      comparison = result;
      renderComparison();
    } catch (err) {
      console.error('MealsController: erro na conferência por IA:', err);
      UIUtils.showToast(err.fromServer ? err.message : 'A IA não respondeu. Tente de novo ou confira visualmente.', 'error');
    } finally {
      btn.textContent = '🤖 Conferir com IA';
      updateCompareButton();
    }
  }

  function describeDifferences({ ausentes, extras }) {
    return [
      ausentes.length > 0 ? `faltou ${ausentes.join(', ')}` : '',
      extras.length > 0 ? `a mais: ${extras.join(', ')}` : ''
    ].filter(Boolean).join('; ');
  }

  const VERDICTS = {
    ok: { css: 'is-ok', title: '✔ Sugestão: cardápio OK' },
    parcial: { css: 'is-ok', title: '✔ Sugestão: OK no que aparece nas fotos' },
    divergente: { css: 'is-divergent', title: '✖ Sugestão: cardápio divergente' },
    inconclusivo: { css: '', title: 'As fotos não mostram os itens do cardápio. Envie outras fotos.' }
  };

  function renderComparison() {
    const { veredito, presentes, ausentes, naoVisiveis, extras, fotosUsadas, fotosTotal } = comparison;
    const { css, title } = VERDICTS[veredito];
    const line = (label, items) => (items.length > 0
      ? `<li><strong>${label}:</strong> ${UIUtils.escapeHtml(items.join(', '))}</li>` : '');

    document.getElementById('meal-ia-result').innerHTML = `
      <div class="ia-result ${css}">
        <strong>${title}</strong>
        <ul>
          ${line('Faltou', ausentes)}
          ${line('A mais (não conta como divergência)', extras)}
          ${line('Não dá para ver nas fotos', naoVisiveis)}
          ${line('Encontrado', presentes)}
          ${fotosUsadas < fotosTotal ? line('Fotos conferidas', [`${fotosUsadas} de ${fotosTotal}`]) : ''}
        </ul>
        ${veredito === 'inconclusivo' ? '' : '<button type="button" class="btn btn-secondary btn-sm" onclick="MealsController.applyComparison()">Usar sugestão</button>'}
      </div>
    `;
  }

  /**
   * Marca o formulário conforme a sugestão e registra as diferenças nas observações
   */
  function applyComparison() {
    document.getElementById('meal-cardapio-ok').checked = comparison.veredito !== 'divergente';
    const differences = describeDifferences(comparison);
    if (differences) {
      const notes = document.getElementById('meal-notes');
      const text = `IA: ${differences}`;
      if (!notes.value.includes(text)) notes.value = [notes.value.trim(), text].filter(Boolean).join('\n');
    }
    UIUtils.showToast('Sugestão aplicada. Revise e salve o registro.', 'info');
  }

  // ==========================================
  // GRAVAÇÃO E EXCLUSÃO
  // ==========================================

  /**
   * Salva o registro de refeição
   * @param {Event} e 
   */
  async function handleSave(e) {
    e.preventDefault();
    const saveBtn = document.getElementById('btn-save-meal');
    saveBtn.disabled = true;
    saveBtn.innerHTML = 'Salvando...';

    try {
      const values = {
        eventoId: document.getElementById('meal-event-id').value,
        data: document.getElementById('meal-date').value,
        refeicao: document.getElementById('meal-type').value,
        contagemRefeitorio: Number(document.getElementById('meal-count-ref').value),
        contagemGastronomia: Number(document.getElementById('meal-count-gastro').value),
        totalContratado: Number(document.getElementById('meal-contracted').value),
        cardapioOk: document.getElementById('meal-cardapio-ok').checked,
        anotacoes: document.getElementById('meal-notes').value
      };
      const newPhotos = pendingPhotos.filter(p => p.fresh).map(p => p.fresh);

      let confirmed;
      if (editingMeal) {
        confirmed = await FirebaseService.updateMeal(editingMeal, values, newPhotos, getRemovedPhotos());
      } else {
        confirmed = await FirebaseService.createMeal(values, newPhotos);
      }

      UIUtils.closeModal('modal-meal');
      UIUtils.showSaved(confirmed, editingMeal ? 'Refeição atualizada com sucesso!' : 'Refeição registrada com sucesso!');
    } catch (err) {
      console.error('MealsController: erro ao salvar refeição:', err);
      UIUtils.showToast('Erro ao salvar refeição. Tente novamente.', 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<span>💾</span> Salvar Registro';
    }
  }

  /**
   * Fotos retiradas durante a edição, na versão atual do registro: o envio em
   * segundo plano pode ter completado a foto depois que o formulário foi aberto
   */
  function getRemovedPhotos() {
    const keptIds = pendingPhotos.filter(p => p.saved).map(p => p.saved.id);
    const removedIds = (editingMeal.fotos || []).map(p => p.id).filter(id => !keptIds.includes(id));
    const current = App.getState().meals.find(m => m.id === editingMeal.id) || editingMeal;
    return (current.fotos || []).filter(p => removedIds.includes(p.id));
  }

  /**
   * Exclui um registro de refeição com confirmação
   * @param {string} id 
   */
  async function handleDelete(id) {
    if (!confirm('Tem certeza que deseja excluir este registro de refeição?')) return;
    try {
      const confirmed = await FirebaseService.deleteMeal(id);
      UIUtils.showSaved(confirmed, 'Registro excluído com sucesso.');
    } catch (err) {
      console.error('MealsController: erro ao excluir refeição:', err);
      UIUtils.showToast('Erro ao excluir refeição.', 'error');
    }
  }

  /**
   * Remove uma refeição prevista do cardápio importado
   * @param {string} id
   */
  async function handleDeleteCardapio(id) {
    if (!confirm('Remover esta refeição do cardápio previsto?')) return;
    try {
      const confirmed = await FirebaseService.deleteCardapio(id);
      UIUtils.showSaved(confirmed, 'Refeição removida do cardápio.');
    } catch (err) {
      console.error('MealsController: erro ao remover do cardápio:', err);
      UIUtils.showToast('Erro ao remover do cardápio.', 'error');
    }
  }

  /**
   * Atualiza a lista na tela, respeitando os filtros de data e tipo de refeição
   */
  function refresh() {
    const { meals, cardapios } = App.getState();
    const dateVal = document.getElementById('filter-date').value;
    const typeVal = document.getElementById('filter-meal-type').value;
    const matches = item => (!dateVal || item.data === dateVal) && (!typeVal || item.refeicao === typeVal);

    render(meals.filter(matches), cardapios.filter(matches));
    updateKPIs(meals);
  }

  /**
   * Limpa os filtros aplicados
   */
  function clearFilters() {
    document.getElementById('filter-date').value = '';
    document.getElementById('filter-meal-type').value = '';
    refresh();
  }

  return {
    refresh,
    clearFilters,
    withContracted,
    openNewModal,
    openFromCardapio,
    openEditModal,
    openPhoto,
    handleSlotChange,
    handlePhotoSelection,
    removePhoto,
    handleCompare,
    applyComparison,
    handleSave,
    handleDelete,
    handleDeleteCardapio
  };
})();

window.MealsController = MealsController;
