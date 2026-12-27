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
          <button class="btn btn-primary" onclick="EventsController.openNewModal()">➕ Criar Evento</button>
        </div>
      `;
      return;
    }

    let html = '';
    eventsList.forEach(event => {
      const isCurrent = currentActiveEvent && currentActiveEvent.id === event.id;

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
              <div>📍 ${UIUtils.escapeHtml(event.local) || 'Local não informado'}</div>
              <div>🗓️ ${UIUtils.formatDateBR(event.dataInicio)} até ${UIUtils.formatDateBR(event.dataFim || event.dataInicio)}</div>
              ${event.descricao ? `<p style="color:var(--slate-500);font-size:0.8rem;margin-top:2px;">${UIUtils.escapeHtml(event.descricao)}</p>` : ''}
            </div>
          </div>

          <div class="event-card-actions">
            <button class="btn btn-primary btn-sm" onclick="App.selectAndOpenEvent('${event.id}')">
              🍽️ Refeições
            </button>
            <button class="btn btn-secondary btn-sm" onclick="App.exportEventPDF('${event.id}')" title="Exportar PDF">
              📄 PDF
            </button>
            <button class="btn btn-secondary btn-sm" onclick="EventsController.openEditModal('${event.id}')" title="Editar">
              ✏️
            </button>
            <button class="btn btn-danger btn-sm" onclick="EventsController.handleDelete('${event.id}')" title="Excluir">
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
    document.getElementById('event-date-start').value = UIUtils.getLocalDateISO();
    document.getElementById('event-date-end').value = UIUtils.getLocalDateISO(7);
    UIUtils.openModal('modal-event');
  }

  /**
   * Abre o modal preenchido para edição de um evento existente
   * @param {string} id 
   */
  function openEditModal(id) {
    const event = App.getState().events.find(e => e.id === id);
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
   */
  async function handleSave(e) {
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

      const confirmed = eventId
        ? await FirebaseService.updateEvent(eventId, payload)
        : await FirebaseService.createEvent(payload);

      UIUtils.closeModal('modal-event');
      UIUtils.showSaved(confirmed, eventId ? 'Evento atualizado com sucesso!' : 'Evento criado com sucesso!');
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
   */
  async function handleDelete(id) {
    if (!navigator.onLine) {
      UIUtils.showToast('Conecte-se à internet para excluir um evento.', 'error');
      return;
    }
    if (!confirm('Atenção: Ao excluir este evento, todas as refeições e cardápios vinculados a ele também serão excluídos. Deseja continuar?')) return;

    try {
      const confirmed = await FirebaseService.deleteEvent(id);
      UIUtils.showSaved(confirmed, 'Evento excluído com sucesso.');
    } catch (err) {
      console.error('EventsController: erro ao excluir evento:', err);
      UIUtils.showToast('Erro ao excluir evento.', 'error');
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

window.EventsController = EventsController;
