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
  let stopWatchingAccess = null;
  let onGranted = null;
  let onRevoked = null;

  /**
   * Observa a sessão e libera o app somente para usuários autorizados
   * @param {Function} onGrantedCallback - Chamado quando o acesso é liberado
   * @param {Function} onRevokedCallback - Chamado quando a sessão termina ou é bloqueada
   */
  function init(onGrantedCallback, onRevokedCallback) {
    onGranted = onGrantedCallback;
    onRevoked = onRevokedCallback;

    if (!FirebaseService.isConnected() || typeof firebase.auth !== 'function') {
      showScreen('error', 'Não foi possível conectar ao servidor. Verifique a internet e tente de novo.');
      return;
    }

    auth = firebase.auth();
    auth.languageCode = 'pt-BR';
    auth.onAuthStateChanged(watchAccess);
  }

  /**
   * Acompanha o cadastro do usuário: um bloqueio vale na hora, mesmo com o app aberto
   * @param {Object|null} user
   */
  function watchAccess(user) {
    if (stopWatchingAccess) stopWatchingAccess();
    stopWatchingAccess = null;

    if (!user) {
      revoke('login');
      return;
    }

    revoke('loading');
    stopWatchingAccess = FirebaseService.watchOwnAccess(user.email, access => {
      if (access.papel) {
        grant(user, access.papel);
      } else if (access.fromCache) {
        // Sem resposta do servidor não dá para afirmar que a pessoa não tem acesso
        if (!papel && !navigator.onLine) {
          showScreen('error', 'Sem internet para verificar seu acesso. O app abre sozinho quando a conexão voltar.');
        }
      } else {
        revoke('denied', user.email);
      }
    }, err => {
      if (err.code === 'permission-denied') {
        revoke('denied', user.email);
      } else {
        console.error('AuthService: erro ao verificar acesso:', err);
        revoke('error', 'Não foi possível verificar seu acesso. Verifique a internet e tente de novo.');
      }
    });
  }

  function grant(user, newPapel) {
    const wasGranted = Boolean(papel);
    papel = newPapel;
    document.body.classList.toggle('is-admin', papel === 'admin');
    if (wasGranted) return;

    const userEl = document.getElementById('nav-user-name');
    userEl.textContent = user.displayName || user.email;
    userEl.title = user.email;
    document.body.classList.add('is-authorized');
    onGranted();
  }

  function revoke(screen, detail) {
    const wasGranted = Boolean(papel);
    papel = null;
    showScreen(screen, detail);
    if (wasGranted) onRevoked();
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
   * Encerra a sessão e apaga os dados guardados neste aparelho, desde que
   * não haja nada esperando para ser enviado
   */
  async function signOut() {
    const pending = SyncService.hasPending();
    if (pending && !confirm('Há dados deste aparelho que ainda não foram enviados. Se você sair, eles só serão enviados quando você entrar de novo aqui. Sair mesmo assim?')) {
      return;
    }

    try {
      await auth.signOut();
      if (!pending) {
        const db = FirebaseService.getDb();
        await db.terminate();
        await db.clearPersistence().catch(() => {}); // Falha se o app estiver aberto em outra aba
      }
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
    getEmail: () => auth.currentUser.email.toLowerCase()
  };
})();

window.AuthService = AuthService;
