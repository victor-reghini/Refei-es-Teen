/**
 * access-controller.js
 * Módulo de Controle de Acessos (aba visível só para admin)
 * Responsabilidade: autorizar pessoas pelo e-mail, mudar o papel e bloquear o acesso.
 */

const AccessController = (() => {
  'use strict';

  const PAPEIS = { editor: 'Equipe', admin: 'Administra acessos' };

  let users = [];
  let stopWatching = null;

  /**
   * Passa a acompanhar a lista de acessos (chamado ao abrir a aba)
   */
  function open() {
    if (stopWatching) return;
    stopWatching = FirebaseService.watchUsers(list => {
      users = list.sort((a, b) => Boolean(a.bloqueado) - Boolean(b.bloqueado) || a.email.localeCompare(b.email));
      render();
    });
  }

  function close() {
    if (stopWatching) stopWatching();
    stopWatching = null;
    users = [];
  }

  function render() {
    const container = document.getElementById('access-list');
    const ownEmail = AuthService.getEmail();

    container.innerHTML = users.map((user, index) => {
      const isSelf = user.email === ownEmail;
      return `
        <div class="access-row ${user.bloqueado ? 'is-blocked' : ''}">
          <div class="access-info">
            <strong>${UIUtils.escapeHtml(user.email)}</strong>
            <span>${isSelf ? 'Você · ' : ''}${PAPEIS[user.papel] || 'Papel inválido'}${user.bloqueado ? ' · Bloqueado' : ''}</span>
          </div>
          ${isSelf ? '' : `
            <div class="access-actions">
              <button class="btn btn-secondary btn-sm" onclick="AccessController.toggleRole(${index})">
                ${user.papel === 'admin' ? 'Tirar admin' : 'Tornar admin'}
              </button>
              <button class="btn ${user.bloqueado ? 'btn-primary' : 'btn-danger'} btn-sm" onclick="AccessController.toggleBlocked(${index})">
                ${user.bloqueado ? 'Liberar' : 'Bloquear'}
              </button>
            </div>
          `}
        </div>
      `;
    }).join('');
  }

  async function save(email, access, message) {
    try {
      const confirmed = await FirebaseService.saveUser(email, access);
      UIUtils.showSaved(confirmed, message);
      return true;
    } catch (err) {
      console.error('AccessController: erro ao salvar acesso:', err);
      UIUtils.showToast('Erro ao salvar o acesso.', 'error');
      return false;
    }
  }

  /**
   * Autoriza um novo e-mail
   * @param {Event} e
   */
  async function handleAdd(e) {
    e.preventDefault();
    const input = document.getElementById('access-email');
    const email = input.value.trim().toLowerCase();

    if (users.some(u => u.email === email)) {
      UIUtils.showToast('Este e-mail já está na lista.', 'info');
      return;
    }
    const saved = await save(email, { papel: 'editor', bloqueado: false }, `${email} já pode entrar.`);
    if (saved) input.value = '';
  }

  function toggleBlocked(index) {
    const user = users[index];
    if (!user.bloqueado && !confirm(`Bloquear ${user.email}? A pessoa perde o acesso na hora, mesmo com o app aberto.`)) return;
    save(user.email, { papel: user.papel, bloqueado: !user.bloqueado },
      user.bloqueado ? `${user.email} foi liberado.` : `${user.email} foi bloqueado.`);
  }

  function toggleRole(index) {
    const user = users[index];
    const papel = user.papel === 'admin' ? 'editor' : 'admin';
    if (papel === 'admin' && !confirm(`Permitir que ${user.email} autorize e bloqueie outras pessoas?`)) return;
    save(user.email, { papel, bloqueado: Boolean(user.bloqueado) }, 'Papel atualizado.');
  }

  return {
    open,
    close,
    handleAdd,
    toggleBlocked,
    toggleRole
  };
})();

window.AccessController = AccessController;
