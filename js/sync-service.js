/**
 * sync-service.js
 * Módulo de Sincronização
 * Responsabilidade: guardar no aparelho as fotos ainda não enviadas, enviá-las assim que
 * houver internet e mostrar ao usuário o que ainda falta sincronizar.
 */

const SyncService = (() => {
  'use strict';

  const DB_NAME = 'refeicoes_teen_fila';
  const STORE = 'fotos';
  const RETRY_MS = 30000;

  let started = false;
  let sending = false;
  let sendAgain = false;
  let writesPending = false;
  let writeCheck = 0;
  let photosPending = 0;

  // ==========================================
  // FILA DE FOTOS (IndexedDB)
  // ==========================================

  /**
   * Executa uma operação na fila de fotos
   * @param {'readonly'|'readwrite'} mode
   * @param {Function} action - Recebe o object store e pode devolver uma IDBRequest
   */
  function withStore(mode, action) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(DB_NAME, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const idb = open.result;
        const tx = idb.transaction(STORE, mode);
        const request = action(tx.objectStore(STORE));
        tx.oncomplete = () => { idb.close(); resolve(request && request.result); };
        tx.onabort = tx.onerror = () => { idb.close(); reject(tx.error); };
      };
    });
  }

  /**
   * @param {Array<{id: string, refeicaoId: string, path: string, blob: Blob}>} photos
   */
  async function addPhotos(photos) {
    await withStore('readwrite', store => { photos.forEach(p => store.put(p)); });
    photosPending += photos.length;
    updateIndicator();
  }

  /**
   * Envia as fotos da fila. Pode ser chamado a qualquer momento.
   */
  async function sendPhotos() {
    if (!started || !navigator.onLine) return;
    if (sending) {
      sendAgain = true;
      return;
    }

    sending = true;
    try {
      const queue = await withStore('readonly', store => store.getAll());
      photosPending = queue.length;
      updateIndicator();

      if (queue.length > 0) {
        // O registro da refeição precisa chegar ao servidor antes das fotos dele
        await FirebaseService.getDb().waitForPendingWrites();
      }
      for (const item of queue) {
        try {
          await sendPhoto(item);
          await withStore('readwrite', store => { store.delete(item.id); });
          photosPending -= 1;
        } catch (err) {
          console.warn('SyncService: foto continua na fila:', err.code || err);
        }
        updateIndicator();
      }
    } catch (err) {
      console.warn('SyncService: envio adiado:', err.code || err);
    } finally {
      sending = false;
    }

    if (sendAgain) {
      sendAgain = false;
      sendPhotos();
    }
  }

  async function sendPhoto(item) {
    const db = FirebaseService.getDb();
    const mealRef = db.collection('refeicoes').doc(item.refeicaoId);
    const hasPhoto = snap => snap.exists && (snap.data().fotos || []).some(f => f.id === item.id);

    // Refeição ou foto excluída antes do envio: não há mais o que enviar
    if (!hasPhoto(await mealRef.get({ source: 'server' }))) return;

    const fileRef = FirebaseService.getStorage().ref(item.path);
    try {
      await fileRef.put(item.blob, { contentType: 'image/jpeg' });
    } catch (err) {
      // As regras não deixam sobrescrever: "unauthorized" pode ser uma foto que já
      // chegou numa tentativa anterior. Se não for, getDownloadURL falha abaixo.
      if (err.code !== 'storage/unauthorized') throw err;
    }
    const url = await fileRef.getDownloadURL();

    await db.runTransaction(async tx => {
      const snap = await tx.get(mealRef);
      if (!hasPhoto(snap)) return;
      tx.update(mealRef, { fotos: snap.data().fotos.map(f => (f.id === item.id ? { ...f, url } : f)) });
    });
  }

  // ==========================================
  // SITUAÇÃO DA SINCRONIZAÇÃO
  // ==========================================

  /**
   * Acompanha as gravações do Firestore até o servidor confirmar todas
   */
  function trackWrites() {
    const check = ++writeCheck;
    // Só mostra "enviando" se demorar, para o aviso não piscar a cada gravação
    setTimeout(() => {
      if (check === writeCheck) {
        writesPending = true;
        updateIndicator();
      }
    }, 400);
    // Espera o próximo ciclo para incluir a gravação que acabou de ser pedida
    setTimeout(async () => {
      try {
        await FirebaseService.getDb().waitForPendingWrites();
      } catch (err) {
        return; // O usuário mudou; a nova sessão faz o próprio acompanhamento
      }
      if (check === writeCheck) {
        writeCheck += 1;
        writesPending = false;
        updateIndicator();
      }
    }, 0);
  }

  function hasPending() {
    return writesPending || photosPending > 0;
  }

  function updateIndicator() {
    const el = document.getElementById('sync-indicator');
    if (!el) return;

    let text = '';
    if (!navigator.onLine) {
      text = hasPending() ? '📴 Sem internet: dados salvos neste aparelho, aguardando envio' : '📴 Sem internet';
    } else if (photosPending > 0) {
      text = `⏳ Enviando ${photosPending} foto${photosPending > 1 ? 's' : ''}...`;
    } else if (writesPending) {
      text = '⏳ Enviando dados...';
    }
    el.textContent = text;
    el.hidden = !text;
  }

  /**
   * Inicia a sincronização da sessão
   */
  function start() {
    started = true;
    // Pede ao navegador para não apagar os dados locais quando faltar espaço
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    trackWrites();
    updateIndicator();
    sendPhotos();
  }

  function stop() {
    started = false;
  }

  window.addEventListener('online', () => { updateIndicator(); sendPhotos(); });
  window.addEventListener('offline', updateIndicator);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sendPhotos(); });
  setInterval(() => { if (photosPending > 0) sendPhotos(); }, RETRY_MS);

  return {
    start,
    stop,
    addPhotos,
    sendPhotos,
    trackWrites,
    hasPending
  };
})();

window.SyncService = SyncService;
