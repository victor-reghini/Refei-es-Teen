/**
 * app.js
 * Ponto de Entrada da Aplicação (Bootstrap & Orquestrador Principal)
 * Responsabilidade: Gerenciamento do estado global, roteamento de abas,
 * coordenação entre os controllers de Eventos, Refeições, Serviços de Dados e PDF.
 */

const App = (() => {
  'use strict';

  // Estado Centralizado da Aplicação
  const state = {
    events: [],
    meals: [],
    activeEvent: null
  };

  /**
   * Retorna cópia do estado atual
   */
  function getState() {
    return state;
  }

  /**
   * Inicialização da aplicação
   */
  async function init() {
    try {
      FirebaseService.init();
      AuthService.init(loadInitialData);
    } catch (err) {
      console.error('App: erro durante a inicialização:', err);
      UIUtils.showToast('Erro ao inicializar o aplicativo.', 'error');
    }
  }

  /**
   * Carrega lista inicial de eventos e refeições
   */
  async function loadInitialData() {
    try {
      state.events = await FirebaseService.getEvents();

      // Se nenhum evento existir, cria um evento padrão automaticamente (só admin pode criar eventos)
      if (state.events.length === 0 && AuthService.isAdmin()) {
        const defaultEvent = await FirebaseService.createEvent({
          nome: 'TeenStreet Brasil 2026',
          local: 'Maringá - PR',
          dataInicio: new Date().toISOString().split('T')[0],
          dataFim: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
          descricao: 'Acampamento Anual TeenStreet',
          ativo: true
        });
        state.events = [defaultEvent];
      }

      state.activeEvent = state.events.find(e => e.ativo) || state.events[0] || null;

      updateEventSelectors();
      updateBanner();
      await reloadMeals();
      EventsController.render(state.events, state.activeEvent);
    } catch (err) {
      console.error('App: erro ao carregar dados iniciais:', err);
      UIUtils.showToast('Erro ao carregar dados do sistema.', 'error');
    }
  }

  /**
   * Alterna entre a visualização de Refeições e a de Eventos
   * @param {'meals'|'events'} tab 
   */
  function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));

    if (tab === 'events') {
      const btnEvents = document.getElementById('tab-btn-events');
      const viewEvents = document.getElementById('view-events');
      if (btnEvents) btnEvents.classList.add('active');
      if (viewEvents) viewEvents.classList.add('active');
      EventsController.render(state.events, state.activeEvent);
    } else {
      const btnMeals = document.getElementById('tab-btn-meals');
      const viewMeals = document.getElementById('view-meals');
      if (btnMeals) btnMeals.classList.add('active');
      if (viewMeals) viewMeals.classList.add('active');
      MealsController.render(state.meals);
    }
  }

  /**
   * Atualiza as informações do banner do evento ativo
   */
  function updateBanner() {
    const nameEl = document.getElementById('banner-event-name');
    if (!state.activeEvent) {
      if (nameEl) nameEl.textContent = 'Nenhum evento cadastrado';
      return;
    }
    const datesEl = document.getElementById('banner-event-dates');
    const locEl = document.getElementById('banner-event-location');
    const badgeEl = document.getElementById('banner-event-badge');
    const selectEl = document.getElementById('event-selector-dropdown');

    if (nameEl) nameEl.textContent = state.activeEvent.nome;
    if (datesEl) {
      datesEl.textContent = `🗓️ ${UIUtils.formatDateBR(state.activeEvent.dataInicio)} até ${UIUtils.formatDateBR(state.activeEvent.dataFim || state.activeEvent.dataInicio)}`;
    }
    if (locEl) {
      locEl.textContent = state.activeEvent.local ? `📍 ${state.activeEvent.local}` : '📍 Sem local';
    }
    if (badgeEl) {
      if (state.activeEvent.ativo) {
        badgeEl.textContent = 'Ativo';
        badgeEl.className = 'event-badge badge-active';
      } else {
        badgeEl.textContent = 'Histórico';
        badgeEl.className = 'event-badge badge-inactive';
      }
    }
    if (selectEl) {
      selectEl.value = state.activeEvent.id;
    }
  }

  /**
   * Preenche os elementos select com os eventos cadastrados
   */
  function updateEventSelectors() {
    const bannerDropdown = document.getElementById('event-selector-dropdown');
    const modalDropdown = document.getElementById('meal-event-id');

    let options = '';
    state.events.forEach(e => {
      options += `<option value="${e.id}">${UIUtils.escapeHtml(e.nome)} (${UIUtils.formatDateBR(e.dataInicio)})</option>`;
    });

    if (bannerDropdown) bannerDropdown.innerHTML = options;
    if (modalDropdown) modalDropdown.innerHTML = options;
  }

  /**
   * Altera o evento ativo selecionado
   * @param {string} eventId 
   */
  async function setActiveEvent(eventId) {
    const selected = state.events.find(e => e.id === eventId);
    if (selected) {
      state.activeEvent = selected;
      updateBanner();
      await reloadMeals();
    }
  }

  /**
   * Seleciona o evento e direciona o usuário para a aba de refeições
   * @param {string} eventId 
   */
  async function selectAndOpenEvent(eventId) {
    await setActiveEvent(eventId);
    switchTab('meals');
  }

  /**
   * Recarrega as refeições do evento ativo
   */
  async function reloadMeals() {
    if (!state.activeEvent) return;
    state.meals = await FirebaseService.getMealsByEvent(state.activeEvent.id);
    MealsController.render(state.meals);
    MealsController.updateKPIs(state.meals);
  }

  /**
   * Recarrega a lista de eventos e sincroniza visualizações
   */
  async function refreshEvents() {
    state.events = await FirebaseService.getEvents();
    if (!state.activeEvent || !state.events.some(e => e.id === state.activeEvent.id)) {
      state.activeEvent = state.events.find(e => e.ativo) || state.events[0] || null;
    }
    updateEventSelectors();
    updateBanner();
    EventsController.render(state.events, state.activeEvent);
    await reloadMeals();
  }

  /**
   * Exporta o relatório em PDF do evento atualmente ativo
   */
  async function exportActiveEventPDF() {
    if (!state.activeEvent) {
      UIUtils.showToast('Nenhum evento ativo selecionado para exportar.', 'error');
      return;
    }
    UIUtils.showToast('Gerando PDF...', 'info');
    await PDFService.generateMealReportPDF(state.activeEvent, state.meals);
    UIUtils.showToast('PDF gerado com sucesso!', 'success');
  }

  /**
   * Exporta o relatório em PDF de um evento específico
   * @param {Object} event 
   */
  async function exportEventPDF(event) {
    UIUtils.showToast(`Gerando PDF do evento ${event.nome}...`, 'info');
    const meals = await FirebaseService.getMealsByEvent(event.id);
    await PDFService.generateMealReportPDF(event, meals);
    UIUtils.showToast('PDF gerado com sucesso!', 'success');
  }

  return {
    init,
    getState,
    switchTab,
    setActiveEvent,
    selectAndOpenEvent,
    reloadMeals,
    refreshEvents,
    updateBanner,
    updateEventSelectors,
    exportActiveEventPDF,
    exportEventPDF
  };
})();

// Bootstrap ao carregar o DOM
window.addEventListener('DOMContentLoaded', () => {
  App.init();
});

// Aliases globais para compatibilidade total com marcação HTML
window.App = App;
window.switchTab = App.switchTab;
window.selecionarEventoAtivo = App.setActiveEvent;
window.selecionarEAbrirEvento = App.selectAndOpenEvent;
window.atualizarBannerEvento = App.updateBanner;
window.atualizarSelectoresEventos = App.updateEventSelectors;
window.recarregarRefeicoes = App.reloadMeals;
window.exportarRelatorioPDF = App.exportActiveEventPDF;
window.exportarPDFDoEvento = App.exportEventPDF;

// Alias para compatibilidade com event handlers que acessam currentActiveEvent
Object.defineProperty(window, 'currentActiveEvent', {
  get: () => App.getState().activeEvent,
  set: (val) => { App.getState().activeEvent = val; }
});
Object.defineProperty(window, 'eventsList', {
  get: () => App.getState().events,
  set: (val) => { App.getState().events = val; }
});
Object.defineProperty(window, 'mealsList', {
  get: () => App.getState().meals,
  set: (val) => { App.getState().meals = val; }
});
