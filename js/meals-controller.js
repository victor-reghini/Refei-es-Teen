/**
 * meals-controller.js
 * Módulo de Controle e Renderização de Refeições
 * Responsabilidade: Gerenciar a interface de refeições, agrupamento cronológico por dia,
 * indicadores (KPIs), filtros, seleção e compressão de fotos e operações de CRUD.
 */

const MealsController = (() => {
  'use strict';

  let pendingPhotos = [];

  /**
   * Renderiza a lista de refeições em ordem cronológica agrupadas por data
   * @param {Array} list - Lista de refeições (ou lista filtrada)
   */
  function render(list) {
    const container = document.getElementById('meals-container');
    if (!container) return;

    if (!list || list.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🍽️</div>
          <h4>Nenhuma refeição registrada</h4>
          <p>Nenhum registro para este evento. Toque no botão abaixo para adicionar a primeira refeição.</p>
          <button class="btn btn-primary" onclick="MealsController.openNewModal()">➕ Nova Refeição</button>
        </div>
      `;
      return;
    }

    const groupedByDate = {};
    list.forEach(m => {
      const d = m.data || 'Sem Data';
      if (!groupedByDate[d]) groupedByDate[d] = [];
      groupedByDate[d].push(m);
    });

    let html = '';
    const sortedDates = Object.keys(groupedByDate).sort();

    sortedDates.forEach(dateKey => {
      const weekday = UIUtils.getWeekdayBR(dateKey);
      const mealsInDate = groupedByDate[dateKey];

      html += `
        <div class="date-group">
          <div class="date-header">
            <span>📅</span>
            <h3>${weekday ? weekday + ', ' : ''}${UIUtils.formatDateBR(dateKey)}</h3>
            <span class="date-count">(${mealsInDate.length} refeição${mealsInDate.length > 1 ? 'ões' : ''})</span>
          </div>
          <div class="meals-list">
      `;

      mealsInDate.forEach(meal => {
        const refCount = Number(meal.contagemRefeitorio) || 0;
        const gastroCount = Number(meal.contagemGastronomia) || 0;
        const totalServido = refCount + gastroCount;
        const totalContratado = Number(meal.totalContratado) || 0;

        let metric3Label = 'Total Servido';
        let metric3ValueHtml = '';

        if (totalContratado > 0) {
          const pct = Math.round((totalServido / totalContratado) * 100);
          let pctClass = 'pct-pill';
          if (pct >= 90 && pct <= 110) pctClass = 'pct-pill pct-pill-ok';
          else if (pct > 110) pctClass = 'pct-pill pct-pill-warn';
          else pctClass = 'pct-pill';

          metric3Label = '% Contratado';
          metric3ValueHtml = `
            <div style="display:flex;flex-direction:column;align-items:center;">
              <span class="${pctClass}" title="Total Servido: ${totalServido.toLocaleString('pt-BR')} / ${totalContratado.toLocaleString('pt-BR')}">${pct}%</span>
              <span style="font-size:0.65rem;color:var(--slate-500);margin-top:1px;">${totalServido.toLocaleString('pt-BR')} / ${totalContratado.toLocaleString('pt-BR')}</span>
            </div>
          `;
        } else {
          metric3Label = 'Total Servido';
          metric3ValueHtml = `<span class="metric-value">${totalServido.toLocaleString('pt-BR')}</span>`;
        }

        const mealColor = UIUtils.getMealColorHex(meal.refeicao);
        const photos = Array.isArray(meal.fotos) ? meal.fotos : [];
        const mealJsonEscaped = JSON.stringify(meal).replace(/'/g, '&apos;');

        html += `
          <div class="meal-card" style="border-left-color: ${mealColor};">
            <div class="meal-card-top">
              <div class="meal-title-wrap">
                <span class="meal-type-pill" style="background: ${mealColor}18; color: ${mealColor};">
                  ${UIUtils.getMealIcon(meal.refeicao)} ${meal.refeicao}
                </span>
                
                ${meal.cardapioOk
                  ? `<span class="event-badge badge-active">✔ OK</span>`
                  : `<span class="event-badge" style="background:var(--danger-bg);color:var(--danger-text);">✖ Divergente</span>`}
              </div>

              <div style="display:flex;align-items:center;gap:4px;">
                <button class="btn btn-secondary btn-sm" onclick='MealsController.openEditModal(${mealJsonEscaped})' title="Editar">
                  ✏️
                </button>
                <button class="btn btn-danger btn-sm admin-only" onclick="MealsController.handleDelete('${meal.id}', () => App.reloadMeals())" title="Excluir">
                  🗑️
                </button>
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
              <div class="metric-item">
                <span class="metric-label">${metric3Label}</span>
                ${metric3ValueHtml}
              </div>
            </div>

            ${meal.anotacoes ? `<div class="meal-notes"><strong>Obs:</strong> ${UIUtils.escapeHtml(meal.anotacoes)}</div>` : ''}

            ${photos.length > 0 ? `
              <div>
                <div style="font-size:0.72rem;font-weight:700;color:var(--slate-500);text-transform:uppercase;margin-bottom:4px;">
                  Fotos (${photos.length})
                </div>
                <div class="photo-gallery">
                  ${photos.map(p => `
                    <img src="${p.url || p.dataUrl}" class="photo-thumb" alt="Foto da refeição" onclick="UIUtils.openLightbox('${p.url || p.dataUrl}')" loading="lazy">
                  `).join('')}
                </div>
              </div>
            ` : ''}
          </div>
        `;
      });

      html += `
          </div>
        </div>
      `;
    });

    container.innerHTML = html;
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

  /**
   * Abre o modal de nova refeição
   * @param {Object} activeEvent 
   */
  function openNewModal(activeEvent = null) {
    const currentEvent = activeEvent || App.getState().activeEvent;
    document.getElementById('modal-meal-title').textContent = 'Novo Registro de Refeição';
    document.getElementById('meal-id').value = '';
    document.getElementById('meal-form').reset();

    const inputGallery = document.getElementById('meal-gallery-input');
    const inputCamera = document.getElementById('meal-camera-input');
    if (inputGallery) inputGallery.value = '';
    if (inputCamera) inputCamera.value = '';

    const inputContracted = document.getElementById('meal-contracted');
    if (inputContracted) inputContracted.value = '';

    if (currentEvent) {
      document.getElementById('meal-event-id').value = currentEvent.id;
    }
    document.getElementById('meal-date').value = new Date().toISOString().split('T')[0];
    document.getElementById('meal-type').value = 'Almoço';
    document.getElementById('meal-cardapio-ok').checked = true;

    pendingPhotos = [];
    renderPreviewPhotos();

    UIUtils.openModal('modal-meal');
  }

  /**
   * Abre o modal de edição preenchido com os dados da refeição
   * @param {Object} meal 
   */
  function openEditModal(meal) {
    const currentEvent = App.getState().activeEvent;
    document.getElementById('modal-meal-title').textContent = 'Editar Registro de Refeição';
    document.getElementById('meal-id').value = meal.id;
    document.getElementById('meal-event-id').value = meal.eventoId || (currentEvent ? currentEvent.id : '');
    document.getElementById('meal-date').value = meal.data || '';
    document.getElementById('meal-type').value = meal.refeicao || 'Café';
    document.getElementById('meal-count-ref').value = meal.contagemRefeitorio ?? '';
    document.getElementById('meal-count-gastro').value = meal.contagemGastronomia ?? '';
    document.getElementById('meal-cardapio-ok').checked = Boolean(meal.cardapioOk);
    document.getElementById('meal-notes').value = meal.anotacoes || '';

    const inputContracted = document.getElementById('meal-contracted');
    if (inputContracted) inputContracted.value = meal.totalContratado ? meal.totalContratado : '';

    const inputGallery = document.getElementById('meal-gallery-input');
    const inputCamera = document.getElementById('meal-camera-input');
    if (inputGallery) inputGallery.value = '';
    if (inputCamera) inputCamera.value = '';

    pendingPhotos = Array.isArray(meal.fotos) ? [...meal.fotos] : [];
    renderPreviewPhotos();

    UIUtils.openModal('modal-meal');
  }

  /**
   * Processa fotos selecionadas através do input file ou câmera
   * @param {Event} event 
   */
  async function handlePhotoSelection(event) {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    const gallery = document.getElementById('meal-photos-preview-gallery');
    if (gallery) {
      const loadingEl = document.createElement('div');
      loadingEl.id = 'photo-loading-indicator';
      loadingEl.style.cssText = 'font-size:0.8rem;color:var(--primary);padding:6px;font-weight:600;display:flex;align-items:center;gap:6px;';
      loadingEl.innerHTML = '<span>⏳</span> Processando foto(s)...';
      gallery.appendChild(loadingEl);
    }

    for (const file of files) {
      try {
        const compressed = await FirebaseService.compressImage(file);
        pendingPhotos.push({
          tempFile: file,
          compressedBlob: compressed.blob,
          dataUrl: compressed.dataUrl,
          url: compressed.dataUrl,
          name: file.name
        });
      } catch (err) {
        console.error('MealsController: erro ao comprimir imagem:', err);
        UIUtils.showToast('Erro ao processar imagem selecionada.', 'error');
      }
    }

    const inputGallery = document.getElementById('meal-gallery-input');
    const inputCamera = document.getElementById('meal-camera-input');
    if (inputGallery) inputGallery.value = '';
    if (inputCamera) inputCamera.value = '';

    renderPreviewPhotos();
  }

  /**
   * Remove uma foto da lista pendente
   * @param {number} index 
   */
  function removePhoto(index) {
    pendingPhotos.splice(index, 1);
    renderPreviewPhotos();
  }

  /**
   * Renderiza as miniaturas de pré-visualização no modal
   */
  function renderPreviewPhotos() {
    const gallery = document.getElementById('meal-photos-preview-gallery');
    if (!gallery) return;

    if (pendingPhotos.length === 0) {
      gallery.innerHTML = '<span style="font-size:0.78rem;color:var(--slate-400);">Nenhuma foto anexada.</span>';
      return;
    }

    gallery.innerHTML = pendingPhotos.map((p, idx) => `
      <div class="photo-preview-item">
        <img src="${p.url || p.dataUrl}" class="photo-thumb" alt="Preview">
        <button type="button" class="remove-photo-btn" onclick="MealsController.removePhoto(${idx})">&times;</button>
      </div>
    `).join('');
  }

  /**
   * Salva o registro de refeição no Firebase
   * @param {Event} e 
   * @param {Function} onSavedCallback 
   */
  async function handleSave(e, onSavedCallback) {
    e.preventDefault();
    const saveBtn = document.getElementById('btn-save-meal');
    saveBtn.disabled = true;
    saveBtn.innerHTML = 'Salvando...';

    try {
      const mealId = document.getElementById('meal-id').value;
      const eventoId = document.getElementById('meal-event-id').value;

      // Realizar upload de todas as fotos pendentes
      const finalPhotos = [];
      for (const p of pendingPhotos) {
        if (p.url && !p.compressedBlob && !p.tempFile) {
          finalPhotos.push({
            id: p.id || Math.random().toString(36).substring(2, 8),
            url: p.url || '',
            dataUrl: p.dataUrl || p.url || '',
            name: p.name || 'foto.jpg',
            path: p.path || '',
            width: Number(p.width) || 0,
            height: Number(p.height) || 0
          });
        } else {
          const uploaded = await FirebaseService.uploadPhoto(p, `eventos/${eventoId}/refeicoes`);
          if (uploaded) {
            finalPhotos.push(uploaded);
          }
        }
      }

      const payload = {
        eventoId: eventoId,
        data: document.getElementById('meal-date').value,
        refeicao: document.getElementById('meal-type').value,
        contagemRefeitorio: document.getElementById('meal-count-ref').value,
        contagemGastronomia: document.getElementById('meal-count-gastro').value,
        totalContratado: document.getElementById('meal-contracted') ? document.getElementById('meal-contracted').value : '',
        cardapioOk: document.getElementById('meal-cardapio-ok').checked,
        anotacoes: document.getElementById('meal-notes').value,
        fotos: finalPhotos
      };

      if (mealId) {
        await FirebaseService.updateMeal(mealId, payload);
        UIUtils.showToast('Refeição atualizada com sucesso!', 'success');
      } else {
        await FirebaseService.createMeal(payload);
        UIUtils.showToast('Refeição registrada com sucesso!', 'success');
      }

      UIUtils.closeModal('modal-meal');

      if (typeof onSavedCallback === 'function') {
        await onSavedCallback();
      }
    } catch (err) {
      console.error('MealsController: erro ao salvar refeição:', err);
      UIUtils.showToast('Erro ao salvar refeição. Tente novamente.', 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<span>💾</span> Salvar Registro';
    }
  }

  /**
   * Exclui um registro de refeição com confirmação
   * @param {string} id 
   * @param {Function} onDeletedCallback 
   */
  async function handleDelete(id, onDeletedCallback) {
    if (confirm('Tem certeza que deseja excluir este registro de refeição?')) {
      try {
        await FirebaseService.deleteMeal(id);
        UIUtils.showToast('Registro excluído com sucesso.', 'info');
        if (typeof onDeletedCallback === 'function') {
          await onDeletedCallback(id);
        }
      } catch (err) {
        console.error('MealsController: erro ao excluir refeição:', err);
        UIUtils.showToast('Erro ao excluir refeição.', 'error');
      }
    }
  }

  /**
   * Aplica filtros de data e tipo de refeição na lista
   * @param {Array} fullMealsList 
   */
  function applyFilters(fullMealsList) {
    const dateVal = document.getElementById('filter-date').value;
    const typeVal = document.getElementById('filter-meal-type').value;

    let filtered = [...fullMealsList];
    if (dateVal) filtered = filtered.filter(m => m.data === dateVal);
    if (typeVal) filtered = filtered.filter(m => m.refeicao === typeVal);

    render(filtered);
  }

  /**
   * Limpa os filtros aplicados
   * @param {Array} fullMealsList 
   */
  function clearFilters(fullMealsList) {
    const dateInput = document.getElementById('filter-date');
    const typeSelect = document.getElementById('filter-meal-type');
    if (dateInput) dateInput.value = '';
    if (typeSelect) typeSelect.value = '';
    render(fullMealsList);
  }

  return {
    render,
    updateKPIs,
    openNewModal,
    openEditModal,
    handlePhotoSelection,
    removePhoto,
    renderPreviewPhotos,
    handleSave,
    handleDelete,
    applyFilters,
    clearFilters
  };
})();

// Aliases globais para compatibilidade
window.MealsController = MealsController;
window.renderizarRefeicoes = (list) => MealsController.render(list || App.getState().meals);
window.abrirModalRefeicao = () => MealsController.openNewModal(App.getState().activeEvent);
window.editarRefeicao = (meal) => MealsController.openEditModal(meal);
window.handleSelectedPhotos = (e) => MealsController.handlePhotoSelection(e);
window.removerFotoAnexada = (idx) => MealsController.removePhoto(idx);
window.renderizarPreviewFotos = MealsController.renderPreviewPhotos;
window.salvarRefeicao = (e) => MealsController.handleSave(e, () => App.reloadMeals());
window.removerRefeicao = (id) => MealsController.handleDelete(id, () => App.reloadMeals());
window.filtrarRefeicoes = () => MealsController.applyFilters(App.getState().meals);
window.limparFiltros = () => MealsController.clearFilters(App.getState().meals);
window.atualizarKPIs = () => MealsController.updateKPIs(App.getState().meals);
