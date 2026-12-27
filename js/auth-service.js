/**
 * auth-service.js
 * Módulo de Autenticação e Controle de Acesso
 * Responsabilidade: login com Google, verificação do papel do usuário e tela de acesso.
 *
 * Esconder botões aqui é só conveniência: quem protege os dados são as regras
 * em firestore.rules e storage.rules.
 */

const AuthService = (() => {
  'use strict';

  const LOGIN_ERRORS = {
    'auth/popup-blocked': 'O navegador bloqueou a janela de login. Permita pop-ups para este site e tente de novo.',
    'auth/network-request-failed': 'Sem conexão. Verifique a internet e tente de novo.',
    'auth/unauthorized-domain': 'Este endereço ainda não foi autorizado no Firebase (Authentication > Configurações > Domínios autorizados).',
    'auth/operation-not-allowed': 'O login com Google ainda não foi ativado no Firebase (Authentication > Método de login).'
  };

  let auth = null;
  let papel = null;
  let onAuthorized = null;

  /**
   * Observa a sessão e libera o app somente para usuários autorizados
   * @param {Function} onAuthorizedCallback - Chamado quando o acesso é liberado
   */
  function init(onAuthorizedCallback) {
    onAuthorized = onAuthorizedCallback;

    if (!FirebaseService.isConnected() || typeof firebase.auth !== 'function') {
      showScreen('error', 'Não foi possível conectar ao servidor. Verifique a internet e tente de novo.');
      return;
    }

    auth = firebase.auth();
    auth.languageCode = 'pt-BR';
    auth.onAuthStateChanged(checkAccess);
  }

  /**
   * Verifica se o usuário logado está na lista de acesso
   * @param {Object|null} user
   */
  async function checkAccess(user) {
    papel = null;

    if (!user) {
      showScreen('login');
      return;
    }

    showScreen('loading');

    let role = null;
    try {
      role = await FirebaseService.getUserRole(user.email);
    } catch (err) {
      console.error('AuthService: erro ao verificar acesso:', err);
      if (auth.currentUser === user) {
        showScreen('error', 'Não foi possível verificar seu acesso. Verifique a internet e tente de novo.');
      }
      return;
    }

    // A sessão pode ter mudado enquanto a consulta estava em andamento
    if (auth.currentUser !== user) return;

    if (!role) {
      FirebaseService.clearLocalData();
      showScreen('denied', user.email);
      return;
    }

    papel = role;
    const userEl = document.getElementById('nav-user-name');
    if (userEl) {
      userEl.textContent = user.displayName || user.email;
      userEl.title = user.email;
    }
    document.body.classList.toggle('is-admin', papel === 'admin');
    document.body.classList.add('is-authorized');

    if (typeof onAuthorized === 'function') await onAuthorized();
  }

  /**
   * Exibe a tela de acesso em um dos estados possíveis, escondendo o app
   * @param {'loading'|'login'|'denied'|'error'} name
   * @param {string} detail - E-mail sem acesso ou mensagem de erro
   */
  function showScreen(name, detail = '') {
    document.body.classList.remove('is-authorized', 'is-admin');
    document.querySelectorAll('.auth-state').forEach(el => {
      el.hidden = el.dataset.authState !== name;
    });
    if (name === 'denied') document.getElementById('auth-denied-email').textContent = detail;
    if (name === 'error') document.getElementById('auth-error-message').textContent = detail;
    if (name === 'login') document.getElementById('auth-login-error').textContent = '';
  }

  /**
   * Abre o login do Google. Usa pop-up porque o redirecionamento não funciona
   * em navegadores que bloqueiam armazenamento de terceiros (Safari, Chrome)
   * quando o site está fora do domínio do Firebase.
   */
  async function signIn() {
    const btn = document.getElementById('btn-google-login');
    const errorEl = document.getElementById('auth-login-error');
    btn.disabled = true;
    errorEl.textContent = '';

    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await auth.signInWithPopup(provider);
    } catch (err) {
      const cancelled = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(err.code);
      if (!cancelled) {
        console.error('AuthService: erro no login:', err);
        errorEl.textContent = LOGIN_ERRORS[err.code] || 'Não foi possível entrar. Tente de novo.';
      }
    } finally {
      btn.disabled = false;
    }
  }

  /**
   * Encerra a sessão e remove os dados guardados neste aparelho pelo app
   */
  async function signOut() {
    try {
      await auth.signOut();
      FirebaseService.clearLocalData();
      window.location.reload();
    } catch (err) {
      console.error('AuthService: erro ao sair:', err);
      UIUtils.showToast('Não foi possível sair. Tente de novo.', 'error');
    }
  }

  return {
    init,
    signIn,
    signOut,
    isAdmin: () => papel === 'admin'
  };
})();

window.AuthService = AuthService;
