/**
 * firebase-service.js
 * Módulo de Gerenciamento da Camada de Dados (Firebase Firestore & Storage)
 * Responsabilidade: inicialização, leitura em tempo real, gravação com autoria e compressão de imagens.
 *
 * Funcionamento sem internet: o Firestore guarda os dados e as gravações no próprio
 * aparelho e envia tudo quando a conexão volta. As fotos usam a fila do SyncService.
 */

const FirebaseService = (() => {
  'use strict';

  // Configuração estática do projeto Firebase
  const firebaseConfig = {
    apiKey: "AIzaSyAedPzbLIpWQZgdOa4z_XVZ7H4K4bgxdgc",
    authDomain: "refeicoes-teen.firebaseapp.com",
    projectId: "refeicoes-teen",
    storageBucket: "refeicoes-teen.firebasestorage.app",
    messagingSenderId: "103356436520",
    appId: "1:103356436520:web:9820ed3c9cb3cfec31251d"
  };

  // Miniatura gravada no registro: aparece sem internet e alimenta o relatório em PDF
  const THUMB_SIZE = 480;
  const THUMB_QUALITY = 0.6;
  // Registros antigos guardavam a foto inteira; acima deste tamanho ela é trocada pela miniatura
  const MAX_THUMB_LENGTH = 100000;

  // Quanto esperar a confirmação do servidor antes de seguir e deixar a gravação em segundo plano
  const SERVER_WAIT_MS = 4000;

  let db = null;
  let storage = null;
  let isConnected = false;

  /**
   * Inicializa o Firebase SDK com persistência offline
   * @returns {boolean}
   */
  function init() {
    if (isConnected) return true;

    try {
      if (typeof firebase === 'undefined') {
        console.warn('SDK do Firebase não está carregado.');
        return false;
      }

      // Versões anteriores deixavam uma cópia dos dados aqui, legível sem login
      localStorage.removeItem('refeicoes_teen_local_events');
      localStorage.removeItem('refeicoes_teen_local_meals');

      firebase.initializeApp(firebaseConfig);
      db = firebase.firestore();
      db.enablePersistence({ synchronizeTabs: true }).catch(err => {
        console.warn('FirebaseService: sem armazenamento offline neste navegador:', err.code);
      });

      storage = firebase.storage();
      storage.setMaxUploadRetryTime(30000);

      isConnected = true;
      return true;
    } catch (err) {
      console.error('FirebaseService: falha na inicialização:', err);
      return false;
    }
  }

  // ==========================================
  // IMAGENS
  // ==========================================

  /**
   * Redimensiona uma imagem e devolve em JPEG
   * @param {string} src - URL ou DataURL
   * @param {number} maxSize - Maior lado, em pixels
   * @param {number} quality
   * @returns {Promise<{canvas: HTMLCanvasElement, dataUrl: string, width: number, height: number}>}
   */
  function resizeImage(src, maxSize, quality) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({
          canvas,
          dataUrl: canvas.toDataURL('image/jpeg', quality),
          width: canvas.width,
          height: canvas.height
        });
      };
      img.onerror = () => reject(new Error('Imagem inválida ou em formato não suportado.'));
      img.src = src;
    });
  }

  /**
   * Prepara uma foto escolhida pelo usuário: versão de envio e miniatura
   * @param {File} file
   * @returns {Promise<{blob: Blob, fullDataUrl: string, dataUrl: string, name: string, width: number, height: number}>}
   */
  async function preparePhoto(file) {
    const objectUrl = URL.createObjectURL(file);
    try {
      const full = await resizeImage(objectUrl, 1200, 0.8);
      const thumb = await resizeImage(full.dataUrl, THUMB_SIZE, THUMB_QUALITY);
      const blob = await new Promise(resolve => full.canvas.toBlob(resolve, 'image/jpeg', 0.8));
      return {
        blob,
        fullDataUrl: full.dataUrl,
        dataUrl: thumb.dataUrl,
        name: (file.name || 'foto').replace(/\.[^/.]+$/, '') + '.jpg',
        width: full.width,
        height: full.height
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  // ==========================================
  // GRAVAÇÃO
  // ==========================================

  function currentEmail() {
    return firebase.auth().currentUser.email.toLowerCase();
  }

  /**
   * Campos de autoria de quem está gravando
   * @param {boolean} isNew - true ao criar o registro
   */
  function signature(isNew) {
    const now = new Date().toISOString();
    const name = firebase.auth().currentUser.displayName || currentEmail();
    const updated = { atualizadoEm: now, atualizadoPor: currentEmail(), atualizadoPorNome: name };
    return isNew
      ? { ...updated, criadoEm: now, criadoPor: currentEmail(), criadoPorNome: name }
      : updated;
  }

  /**
   * Aguarda a gravação sem travar quando não há internet. O dado já está salvo no
   * aparelho; a promessa do Firestore só termina quando o servidor confirma.
   * @param {Promise} write
   * @returns {Promise<boolean>} true se o servidor confirmou, false se ficou para enviar depois
   */
  async function commit(write) {
    SyncService.trackWrites();
    let waiting = true;

    const confirmed = write.then(() => true, err => {
      if (waiting) throw err;
      console.error('FirebaseService: gravação recusada pelo servidor:', err);
      UIUtils.showToast('Uma alteração feita sem internet foi recusada pelo servidor. Confira os registros.', 'error');
      return false;
    });
    const timeout = new Promise(resolve => {
      setTimeout(() => resolve(false), navigator.onLine ? SERVER_WAIT_MS : 0);
    });

    try {
      return await Promise.race([confirmed, timeout]);
    } finally {
      waiting = false;
    }
  }

  // ==========================================
  // CONTROLE DE ACESSO
  // ==========================================

  /**
   * Acompanha o cadastro de acesso do usuário logado
   * @param {string} email
   * @param {Function} onChange - Recebe {papel, fromCache}; papel é null sem acesso
   * @param {Function} onError
   * @returns {Function} Cancela o acompanhamento
   */
  function watchOwnAccess(email, onChange, onError) {
    return db.collection('usuarios').doc(email.toLowerCase()).onSnapshot({ includeMetadataChanges: true }, doc => {
      const data = doc.data();
      const allowed = data && !data.bloqueado && ['admin', 'editor'].includes(data.papel);
      onChange({ papel: allowed ? data.papel : null, fromCache: doc.metadata.fromCache });
    }, onError);
  }

  function watchUsers(onChange) {
    return db.collection('usuarios').onSnapshot(snap => {
      onChange(snap.docs.map(doc => ({ email: doc.id, ...doc.data() })));
    }, err => console.warn('FirebaseService: acessos indisponíveis:', err.code));
  }

  /**
   * Autoriza uma pessoa ou altera o acesso existente
   * @param {string} email
   * @param {{papel?: string, bloqueado?: boolean}} access
   */
  function saveUser(email, access) {
    return commit(db.collection('usuarios').doc(email).set({ ...access, ...signature(false) }, { merge: true }));
  }

  // ==========================================
  // LEITURA EM TEMPO REAL
  // ==========================================

  function watchQuery(query, onChange) {
    return query.onSnapshot({ includeMetadataChanges: true }, snap => {
      onChange(snap.docs.map(doc => ({
        ...doc.data(),
        id: doc.id,
        pendente: doc.metadata.hasPendingWrites
      })));
    }, err => console.warn('FirebaseService: leitura interrompida:', err.code));
  }

  function watchEvents(onChange) {
    return watchQuery(db.collection('eventos').orderBy('dataInicio', 'desc'), onChange);
  }

  function watchMeals(eventoId, onChange) {
    return watchQuery(db.collection('refeicoes').where('eventoId', '==', eventoId), onChange);
  }

  function watchCardapios(eventoId, onChange) {
    return watchQuery(db.collection('cardapios').where('eventoId', '==', eventoId), onChange);
  }

  async function getByEvent(collection, eventoId) {
    const snap = await db.collection(collection).where('eventoId', '==', eventoId).get();
    return snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
  }

  // ==========================================
  // EVENTOS
  // ==========================================

  function createEvent(eventData) {
    return commit(db.collection('eventos').add({ ...eventData, ...signature(true) }));
  }

  function updateEvent(id, eventData) {
    return commit(db.collection('eventos').doc(id).update({ ...eventData, ...signature(false) }));
  }

  /**
   * Exclui o evento com suas refeições e cardápios. Só chamar com internet: sem ela,
   * ficariam para trás os registros que este aparelho ainda não conhece.
   */
  async function deleteEvent(id) {
    const batch = db.batch();
    for (const collection of ['refeicoes', 'cardapios']) {
      const docs = await getByEvent(collection, id);
      docs.forEach(doc => batch.delete(db.collection(collection).doc(doc.id)));
    }
    batch.delete(db.collection('eventos').doc(id));
    return commit(batch.commit());
  }

  // ==========================================
  // REFEIÇÕES
  // ==========================================

  const MEAL_ORDER_MAP = {
    'Café': 1,
    'Café da Manhã': 1,
    'Almoço': 2,
    'Lanche': 3,
    'Lanche da Tarde': 3,
    'Jantar': 4,
    'Ceia': 5
  };

  function getMealOrder(mealName) {
    return MEAL_ORDER_MAP[mealName] || 99;
  }

  /**
   * Coloca as fotos novas na fila de envio e devolve como ficam no registro
   */
  async function queuePhotos(refeicaoId, eventoId, newPhotos) {
    const queue = [];
    const entries = newPhotos.map(photo => {
      const id = db.collection('refeicoes').doc().id;
      const path = `eventos/${eventoId}/refeicoes/${id}.jpg`;
      queue.push({ id, refeicaoId, path, blob: photo.blob });
      // url vazia indica foto ainda não enviada
      return { id, path, url: '', dataUrl: photo.dataUrl, name: photo.name, width: photo.width, height: photo.height };
    });
    if (queue.length > 0) await SyncService.addPhotos(queue);
    return entries;
  }

  /**
   * @param {Object} values - Campos do formulário
   * @param {Array} newPhotos - Fotos vindas de preparePhoto
   */
  async function createMeal(values, newPhotos) {
    const ref = db.collection('refeicoes').doc();
    const fotos = await queuePhotos(ref.id, values.eventoId, newPhotos);
    const confirmed = await commit(ref.set({
      ...values,
      ordemRefeicao: getMealOrder(values.refeicao),
      fotos,
      ...signature(true)
    }));
    SyncService.sendPhotos();
    return confirmed;
  }

  /**
   * Grava só o que mudou, para não desfazer alterações que outra pessoa
   * tenha feito no mesmo registro enquanto este aparelho estava sem internet
   * @param {Object} original - Registro como estava ao abrir a edição
   * @param {Object} values
   * @param {Array} newPhotos
   * @param {Array} removedPhotos - Itens de original.fotos retirados
   */
  async function updateMeal(original, values, newPhotos, removedPhotos) {
    const ref = db.collection('refeicoes').doc(original.id);
    const changes = {};
    Object.keys(values).forEach(key => {
      if (values[key] !== original[key]) changes[key] = values[key];
    });
    if (changes.refeicao) changes.ordemRefeicao = getMealOrder(changes.refeicao);

    const added = await queuePhotos(original.id, values.eventoId, newPhotos);
    const removed = [...removedPhotos];
    for (const photo of original.fotos || []) {
      const isHeavy = photo.path && photo.url && (photo.dataUrl || '').length > MAX_THUMB_LENGTH;
      if (isHeavy && !removed.includes(photo)) {
        const thumb = await resizeImage(photo.dataUrl, THUMB_SIZE, THUMB_QUALITY);
        removed.push(photo);
        added.unshift({ ...photo, dataUrl: thumb.dataUrl });
      }
    }

    const { arrayUnion, arrayRemove } = firebase.firestore.FieldValue;
    const batch = db.batch();
    if (removed.length > 0) batch.update(ref, { fotos: arrayRemove(...removed), ...signature(false) });
    batch.update(ref, {
      ...changes,
      ...(added.length > 0 ? { fotos: arrayUnion(...added) } : {}),
      ...signature(false)
    });
    const confirmed = await commit(batch.commit());
    SyncService.sendPhotos();
    return confirmed;
  }

  function deleteMeal(id) {
    return commit(db.collection('refeicoes').doc(id).delete());
  }

  // ==========================================
  // CARDÁPIOS PREVISTOS
  // ==========================================

  /**
   * Grava o cardápio importado. O ID é fixo por evento, data e refeição, então
   * importar de novo atualiza em vez de duplicar.
   * @param {string} eventoId
   * @param {Array<{data: string, refeicao: string, quantidade: number, horario: string, itens: string[]}>} cardapios
   */
  function saveCardapios(eventoId, cardapios) {
    const batch = db.batch();
    cardapios.forEach(c => {
      const ordemRefeicao = getMealOrder(c.refeicao);
      const ref = db.collection('cardapios').doc(`${eventoId}_${c.data}_${ordemRefeicao}`);
      batch.set(ref, { ...c, eventoId, ordemRefeicao, ...signature(false) });
    });
    return commit(batch.commit());
  }

  function deleteCardapio(id) {
    return commit(db.collection('cardapios').doc(id).delete());
  }

  return {
    init,
    firebaseConfig,
    isConnected: () => isConnected,
    getDb: () => db,
    getStorage: () => storage,
    preparePhoto,
    watchOwnAccess,
    watchUsers,
    saveUser,
    watchEvents,
    watchMeals,
    watchCardapios,
    getByEvent,
    createEvent,
    updateEvent,
    deleteEvent,
    createMeal,
    updateMeal,
    deleteMeal,
    saveCardapios,
    deleteCardapio,
    getMealOrder
  };
})();

window.FirebaseService = FirebaseService;
window.FirebaseAppModule = FirebaseService; // Alias compatível
