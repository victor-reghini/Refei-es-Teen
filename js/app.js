/**
 * app.js
 * Ponto de Entrada da Aplicação (Bootstrap & Orquestrador Principal)
 * Responsabilidade: Gerenciamento do estado global, roteamento de abas,
 * coordenação entre os controllers de Eventos, Refeições, Serviços de Dados e PDF.
 */

const App = (() => {
  'use strict';

  // Estado Centralizado da Aplicação, mantido em dia pelas leituras em tempo real
  const state = {
    events: [],
    meals: [],
    cardapios: [],
    activeEvent: null
  };

  // Funções que cancelam as leituras em tempo real
  let stopEvents = null;
  let stopEventData = [];

  /**
   * Retorna o estado atual
   */
  function getState() {
    return state;
  }

  /**
   * Inicialização da aplicação
   */
  function init() {
    FirebaseService.init();
    AuthService.init(start, stop);
  }

  /**
   * Começa a acompanhar os dados quando o acesso é liberado
   */
  function start() {
    SyncService.start();
    stopEvents = FirebaseService.watchEvents(handleEvents);
  }

  /**
   * Para tudo quando a sessão termina ou é bloqueada
   */
  function stop() {
    SyncService.stop();
    AccessController.close();
    UIUtils.closeModal('modal-meal');
    UIUtils.closeModal('modal-event');
    if (stopEvents) stopEvents();
    stopEvents = null;
    selectEvent(null);
    state.events = [];
  }

  function handleEvents(events) {
    state.events = events;
    const current = state.activeEvent && events.find(e => e.id === state.activeEvent.id);

    updateEventSelectors();
    if (current) {
      state.activeEvent = current;
      updateBanner();
    } else {
      selectEvent(events.find(e => e.ativo) || events[0] || null);
    }
    EventsController.render(state.events, state.activeEvent);
  }

  /**
   * Troca o evento em exibição e passa a acompanhar os dados dele
   * @param {Object|null} event
   */
  function selectEvent(event) {
    stopEventData.forEach(stopWatching => stopWatching());
    stopEventData = [];
    state.activeEvent = event;
    state.meals = [];
    state.cardapios = [];
    updateBanner();

    if (!event) {
      MealsController.refresh();
      return;
    }
    document.getElementById('meals-container').innerHTML = '<div class="empty-state"><p>Carregando refeições...</p></div>';
    stopEventData = [
      FirebaseService.watchMeals(event.id, meals => {
        state.meals = meals;
        MealsController.refresh();
      }),
      FirebaseService.watchCardapios(event.id, cardapios => {
        state.cardapios = cardapios;
        MealsController.refresh();
      })
    ];
  }

  /**
   * Alterna entre as abas
   * @param {'meals'|'events'|'access'} tab 
   */
  function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.toggle('active', btn.id === `tab-btn-${tab}`));
    document.querySelectorAll('.view-section').forEach(sec => sec.classList.toggle('active', sec.id === `view-${tab}`));

    if (tab === 'events') EventsController.render(state.events, state.activeEvent);
    if (tab === 'access') AccessController.open();
  }

  /**
   * Atualiza as informações do banner do evento ativo
   */
  function updateBanner() {
    const event = state.activeEvent;
    const badgeEl = document.getElementById('banner-event-badge');

    document.getElementById('banner-event-name').textContent = event ? event.nome : 'Nenhum evento cadastrado';
    document.getElementById('banner-event-dates').textContent = event
      ? `🗓️ ${UIUtils.formatDateBR(event.dataInicio)} até ${UIUtils.formatDateBR(event.dataFim || event.dataInicio)}` : '';
    document.getElementById('banner-event-location').textContent = event ? `📍 ${event.local || 'Sem local'}` : '';
    document.getElementById('banner-event-actions').hidden = !event;
    badgeEl.hidden = !event;
    if (!event) return;

    badgeEl.textContent = event.ativo ? 'Ativo' : 'Histórico';
    badgeEl.className = `event-badge ${event.ativo ? 'badge-active' : 'badge-inactive'}`;
    document.getElementById('event-selector-dropdown').value = event.id;
  }

  /**
   * Preenche os elementos select com os eventos cadastrados
   */
  function updateEventSelectors() {
    const options = state.events.map(e =>
      `<option value="${e.id}">${UIUtils.escapeHtml(e.nome)} (${UIUtils.formatDateBR(e.dataInicio)})</option>`
    ).join('');

    ['event-selector-dropdown', 'meal-event-id'].forEach(id => {
      const select = document.getElementById(id);
      const selected = select.value; // O formulário pode estar aberto durante a atualização
      select.innerHTML = options;
      if (state.events.some(e => e.id === selected)) select.value = selected;
    });
  }

  /**
   * Altera o evento ativo selecionado
   * @param {string} eventId 
   */
  function setActiveEvent(eventId) {
    const selected = state.events.find(e => e.id === eventId);
    if (selected) selectEvent(selected);
  }

  /**
   * Seleciona o evento e direciona o usuário para a aba de refeições
   * @param {string} eventId 
   */
  function selectAndOpenEvent(eventId) {
    setActiveEvent(eventId);
    switchTab('meals');
  }

  /**
   * Exporta o relatório em PDF de um evento
   * @param {string} eventId - Padrão: evento ativo
   */
  async function exportEventPDF(eventId = state.activeEvent && state.activeEvent.id) {
    const event = state.events.find(e => e.id === eventId);
    if (!event) {
      UIUtils.showToast('Nenhum evento selecionado para exportar.', 'error');
      return;
    }

    UIUtils.showToast(`Gerando PDF do evento ${event.nome}...`, 'info');
    try {
      const [meals, cardapios] = await Promise.all([
        FirebaseService.getByEvent('refeicoes', event.id),
        FirebaseService.getByEvent('cardapios', event.id)
      ]);
      meals.sort((a, b) => a.data.localeCompare(b.data)
        || FirebaseService.getMealOrder(a.refeicao) - FirebaseService.getMealOrder(b.refeicao));
      await PDFService.generateMealReportPDF(event, MealsController.withContracted(meals, cardapios));
      UIUtils.showToast('PDF gerado com sucesso!', 'success');
    } catch (err) {
      console.error('App: erro ao gerar PDF:', err);
      UIUtils.showToast('Erro ao gerar o PDF.', 'error');
    }
  }

  return {
    init,
    getState,
    switchTab,
    setActiveEvent,
    selectAndOpenEvent,
    exportEventPDF
  };
})();

window.App = App;

window.addEventListener('DOMContentLoaded', App.init);

// PWA: abre sem internet e pode ser instalado no celular
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('App: service worker indisponível:', err));
  });
}
