/**
 * events-controller.js
 * Módulo de Controle e Renderização de Eventos
 * Responsabilidade: Gerenciar a interface de eventos (listagem, criação, edição e exclusão).
 */

const EventsController = (() => {
  'use strict';

  /**
   * Renderiza a lista de eventos na grade da aba de Eventos
   * @param {Array} eventsList - Lista de eventos
   * @param {Object} currentActiveEvent - Evento atualmente selecionado
   */
  function render(eventsList, currentActiveEvent) {
    const container = document.getElementById('events-grid-container');
    if (!container) return;

    if (!eventsList || eventsList.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">📅</div>
          <h4>Nenhum evento criado</h4>
          <p>É preciso ter um evento para registrar refeições.</p>
          <button class="btn btn-primary admin-only" onclick="EventsController.openNewModal()">➕ Criar Evento</button>
        </div>
      `;
      return;
    }

    let html = '';
    eventsList.forEach(event => {
      const isCurrent = currentActiveEvent && currentActiveEvent.id === event.id;
      const eventJsonEscaped = JSON.stringify(event).replace(/'/g, '&apos;');

      html += `
        <div class="event-card ${isCurrent ? 'current-active' : ''}">
          <div>
            <div class="event-card-header">
              <h3 style="font-size:1.05rem;font-weight:800;color:var(--slate-900);">${UIUtils.escapeHtml(event.nome)}</h3>
              <span class="event-badge ${event.ativo ? 'badge-active' : 'badge-inactive'}">
                ${event.ativo ? 'Ativo' : 'Histórico'}
              </span>
            </div>
            
            <div style="font-size:0.84rem;color:var(--slate-600);margin-top:6px;display:flex;flex-direction:column;gap:3px;">
              <div>📍 ${event.local || 'Local não informado'}</div>
              <div>🗓️ ${UIUtils.formatDateBR(event.dataInicio)} até ${UIUtils.formatDateBR(event.dataFim || event.dataInicio)}</div>
              ${event.descricao ? `<p style="color:var(--slate-500);font-size:0.8rem;margin-top:2px;">${UIUtils.escapeHtml(event.descricao)}</p>` : ''}
            </div>
          </div>

          <div class="event-card-actions">
            <button class="btn btn-primary btn-sm" onclick="App.selectAndOpenEvent('${event.id}')">
              🍽️ Refeições
            </button>
            <button class="btn btn-secondary btn-sm" onclick='App.exportEventPDF(${eventJsonEscaped})' title="Exportar PDF">
              📄 PDF
            </button>
            <button class="btn btn-secondary btn-sm admin-only" onclick='EventsController.openEditModal(${eventJsonEscaped})' title="Editar">
              ✏️
            </button>
            <button class="btn btn-danger btn-sm admin-only" onclick="EventsController.handleDelete('${event.id}', () => App.refreshEvents())" title="Excluir">
              🗑️
            </button>
          </div>
        </div>
      `;
    });

    container.innerHTML = html;
  }

  /**
   * Abre o modal para cadastrar um novo evento com campos limpos e valores padrão
   */
  function openNewModal() {
    document.getElementById('modal-event-title').textContent = 'Novo Evento';
    document.getElementById('event-id').value = '';
    document.getElementById('event-form').reset();
    document.getElementById('event-active').checked = true;
    document.getElementById('event-date-start').value = new Date().toISOString().split('T')[0];
    document.getElementById('event-date-end').value = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
    UIUtils.openModal('modal-event');
  }

  /**
   * Abre o modal preenchido para edição de um evento existente
   * @param {Object} event 
   */
  function openEditModal(event) {
    if (!event) return openNewModal();
    document.getElementById('modal-event-title').textContent = 'Editar Evento';
    document.getElementById('event-id').value = event.id;
    document.getElementById('event-name').value = event.nome || '';
    document.getElementById('event-location').value = event.local || '';
    document.getElementById('event-date-start').value = event.dataInicio || '';
    document.getElementById('event-date-end').value = event.dataFim || '';
    document.getElementById('event-description').value = event.descricao || '';
    document.getElementById('event-active').checked = Boolean(event.ativo);
    UIUtils.openModal('modal-event');
  }

  /**
   * Manipula o envio do formulário de evento (Criação / Atualização)
   * @param {Event} e 
   * @param {Function} onSavedCallback 
   */
  async function handleSave(e, onSavedCallback) {
    e.preventDefault();
    const saveBtn = document.getElementById('btn-save-event');
    saveBtn.disabled = true;
    saveBtn.innerHTML = 'Salvando...';

    try {
      const eventId = document.getElementById('event-id').value;
      const payload = {
        nome: document.getElementById('event-name').value,
        local: document.getElementById('event-location').value,
        dataInicio: document.getElementById('event-date-start').value,
        dataFim: document.getElementById('event-date-end').value,
        descricao: document.getElementById('event-description').value,
        ativo: document.getElementById('event-active').checked
      };

      let savedEvent = null;
      if (eventId) {
        savedEvent = await FirebaseService.updateEvent(eventId, payload);
        UIUtils.showToast('Evento atualizado com sucesso!', 'success');
      } else {
        savedEvent = await FirebaseService.createEvent(payload);
        UIUtils.showToast('Evento criado com sucesso!', 'success');
      }

      UIUtils.closeModal('modal-event');

      if (typeof onSavedCallback === 'function') {
        await onSavedCallback(savedEvent);
      }
    } catch (err) {
      console.error('EventsController: erro ao salvar evento:', err);
      UIUtils.showToast('Erro ao salvar evento.', 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<span>💾</span> Salvar Evento';
    }
  }

  /**
   * Confirma e executa a exclusão de um evento
   * @param {string} id 
   * @param {Function} onDeletedCallback 
   */
  async function handleDelete(id, onDeletedCallback) {
    if (confirm('Atenção: Ao excluir este evento, todas as refeições vinculadas a ele também serão excluídas. Deseja continuar?')) {
      try {
        await FirebaseService.deleteEvent(id);
        UIUtils.showToast('Evento excluído com sucesso.', 'info');
        if (typeof onDeletedCallback === 'function') {
          await onDeletedCallback(id);
        }
      } catch (err) {
        console.error('EventsController: erro ao excluir evento:', err);
        UIUtils.showToast('Erro ao excluir evento.', 'error');
      }
    }
  }

  return {
    render,
    openNewModal,
    openEditModal,
    handleSave,
    handleDelete
  };
})();

// Aliases globais para compatibilidade
window.EventsController = EventsController;
window.renderizarEventos = () => EventsController.render(App.getState().events, App.getState().activeEvent);
window.abrirModalNovoEvento = EventsController.openNewModal;
window.abrirModalEvento = EventsController.openEditModal;
window.salvarEvento = (e) => EventsController.handleSave(e, () => App.refreshEvents());
window.removerEvento = (id) => EventsController.handleDelete(id, () => App.refreshEvents());
