/**
 * firebase-service.js
 * Módulo de Gerenciamento da Camada de Dados (Firebase Firestore & Storage + Cache Local Offline)
 * Responsabilidade: Inicialização, persistência, sanitização, upload e compressão de imagens.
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

  const LOCAL_EVENTS_KEY = 'refeicoes_teen_local_events';
  const LOCAL_MEALS_KEY = 'refeicoes_teen_local_meals';

  let firebaseApp = null;
  let db = null;
  let storage = null;
  let isConnected = false;

  /**
   * Sanitizador recursivo para garantir que nenhum campo 'undefined' ou 'null' seja enviado ao Firestore
   * @param {*} data 
   * @returns {*}
   */
  function sanitizeForFirestore(data) {
    if (data === undefined || data === null) return '';
    if (Array.isArray(data)) {
      return data.map(sanitizeForFirestore);
    }
    if (typeof data === 'object' && !(data instanceof Date)) {
      const cleaned = {};
      for (const key of Object.keys(data)) {
        const val = data[key];
        if (val !== undefined && val !== null) {
          cleaned[key] = sanitizeForFirestore(val);
        } else {
          cleaned[key] = '';
        }
      }
      return cleaned;
    }
    return data;
  }

  /**
   * Inicializa o Firebase SDK com persistência offline
   * @returns {boolean}
   */
  function init() {
    try {
      if (typeof firebase === 'undefined') {
        console.warn('SDK do Firebase não está carregado.');
        return false;
      }

      if (firebase.apps && firebase.apps.length > 0) {
        firebaseApp = firebase.app();
      } else {
        firebaseApp = firebase.initializeApp(firebaseConfig);
      }

      db = firebase.firestore();

      // Ativar persistência offline se disponível
      try {
        db.enablePersistence({ synchronizeTabs: true }).catch(err => {
          if (err.code !== 'failed-precondition' && err.code !== 'unimplemented') {
            console.warn('Persistência Firestore:', err.code);
          }
        });
      } catch (e) {
        // Ignora caso já esteja configurado
      }

      if (firebaseConfig.storageBucket) {
        storage = firebase.storage();
      }

      isConnected = true;
      console.log('FirebaseService: conectado com sucesso ao projeto:', firebaseConfig.projectId);
      return true;
    } catch (err) {
      console.error('FirebaseService: falha na inicialização:', err);
      isConnected = false;
      db = null;
      storage = null;
      return false;
    }
  }

  /**
   * Comprime imagens no navegador gerando Blob e DataURL em Base64
   * @param {File} file 
   * @param {number} maxWidth 
   * @param {number} maxHeight 
   * @param {number} quality 
   * @returns {Promise<{dataUrl: string, blob: Blob, name: string, width: number, height: number}>}
   */
  async function compressImage(file, maxWidth = 1200, maxHeight = 1200, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target.result;
        img.onload = () => {
          let width = img.width || 800;
          let height = img.height || 600;

          if (width > height) {
            if (width > maxWidth) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            }
          } else {
            if (height > maxHeight) {
              width = Math.round((width * maxHeight) / height);
              height = maxHeight;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          const compressedDataUrl = canvas.toDataURL('image/jpeg', quality);

          canvas.toBlob((blob) => {
            resolve({
              dataUrl: compressedDataUrl,
              blob: blob,
              name: (file.name || 'foto').replace(/\.[^/.]+$/, '') + '.jpg',
              width: width,
              height: height
            });
          }, 'image/jpeg', quality);
        };
        img.onerror = (err) => reject(err);
      };
      reader.onerror = (err) => reject(err);
    });
  }

  /**
   * Realiza upload de foto com salvamento simultâneo de dataUrl Base64
   * @param {Object|File|string} photoItem 
   * @param {string} pathPrefix 
   * @returns {Promise<Object>}
   */
  async function uploadPhoto(photoItem, pathPrefix = 'refeicoes') {
    let blobToUpload = null;
    let dataUrlFallback = '';
    let fileName = 'foto.jpg';
    let width = 800;
    let height = 600;

    if (photoItem instanceof File) {
      const compressed = await compressImage(photoItem);
      blobToUpload = compressed.blob;
      dataUrlFallback = compressed.dataUrl;
      fileName = compressed.name || photoItem.name || 'foto.jpg';
      width = compressed.width || 800;
      height = compressed.height || 600;
    } else if (photoItem && typeof photoItem === 'object') {
      if (photoItem.compressedBlob instanceof Blob) {
        blobToUpload = photoItem.compressedBlob;
      }
      dataUrlFallback = photoItem.dataUrl || photoItem.url || '';
      fileName = photoItem.name || 'foto.jpg';
      width = Number(photoItem.width) || 800;
      height = Number(photoItem.height) || 600;

      if (!blobToUpload && photoItem.tempFile instanceof File) {
        try {
          const compressed = await compressImage(photoItem.tempFile);
          blobToUpload = compressed.blob;
          if (!dataUrlFallback) dataUrlFallback = compressed.dataUrl;
          width = compressed.width || width;
          height = compressed.height || height;
        } catch (e) {
          console.warn('Erro ao recomprimir tempFile:', e);
        }
      }
    } else if (typeof photoItem === 'string') {
      dataUrlFallback = photoItem;
    }

    const timestamp = Date.now();
    const randomStr = Math.random().toString(36).substring(2, 8);
    const cleanFileName = `${timestamp}_${randomStr}_${(fileName || 'foto.jpg').replace(/[^a-zA-Z0-9._-]/g, '_')}`;

    if (isConnected && storage && blobToUpload) {
      try {
        const storageRef = storage.ref(`${pathPrefix}/${cleanFileName}`);
        const uploadTask = await storageRef.put(blobToUpload, {
          contentType: 'image/jpeg'
        });
        const downloadURL = await uploadTask.ref.getDownloadURL();
        return sanitizeForFirestore({
          id: randomStr,
          url: downloadURL || dataUrlFallback || '',
          dataUrl: dataUrlFallback || '',
          name: fileName || cleanFileName,
          path: storageRef.fullPath || '',
          width: width,
          height: height
        });
      } catch (err) {
        console.warn('Firebase Storage upload indisponível, utilizando Base64:', err);
      }
    }

    return sanitizeForFirestore({
      id: randomStr,
      url: dataUrlFallback || '',
      dataUrl: dataUrlFallback || '',
      name: fileName || cleanFileName,
      path: '',
      width: width,
      height: height
    });
  }

  // ==========================================
  // PERSISTÊNCIA LOCAL (OFFLINE CACHE)
  // ==========================================

  function getLocalEvents() {
    try {
      const raw = localStorage.getItem(LOCAL_EVENTS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function saveLocalEvents(events) {
    try {
      localStorage.setItem(LOCAL_EVENTS_KEY, JSON.stringify(events));
    } catch (e) {
      console.error('Erro ao salvar eventos localmente:', e);
    }
  }

  function getLocalMeals() {
    try {
      const raw = localStorage.getItem(LOCAL_MEALS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function saveLocalMeals(meals) {
    try {
      localStorage.setItem(LOCAL_MEALS_KEY, JSON.stringify(meals));
    } catch (e) {
      console.error('Erro ao salvar refeições localmente:', e);
    }
  }

  /**
   * Remove os dados do app guardados neste aparelho
   */
  function clearLocalData() {
    localStorage.removeItem(LOCAL_EVENTS_KEY);
    localStorage.removeItem(LOCAL_MEALS_KEY);
  }

  // ==========================================
  // CONTROLE DE ACESSO
  // ==========================================

  /**
   * Busca o papel do usuário na lista de acesso (coleção "usuarios")
   * @param {string} email
   * @returns {Promise<'admin'|'editor'|null>} null quando não tem acesso
   */
  async function getUserRole(email) {
    try {
      const doc = await db.collection('usuarios').doc(email.toLowerCase()).get();
      const papel = doc.exists ? doc.data().papel : null;
      return ['admin', 'editor'].includes(papel) ? papel : null;
    } catch (err) {
      if (err.code === 'permission-denied') return null;
      throw err;
    }
  }

  // ==========================================
  // OPERAÇÕES DE EVENTOS (CRUD)
  // ==========================================

  async function getEvents() {
    if (isConnected && db) {
      try {
        const snapshot = await db.collection('eventos').orderBy('dataInicio', 'desc').get();
        const events = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        saveLocalEvents(events);
        return events;
      } catch (err) {
        console.warn('Erro ao buscar eventos do Firebase, usando cache local:', err);
      }
    }
    return getLocalEvents().sort((a, b) => (b.dataInicio || '').localeCompare(a.dataInicio || ''));
  }

  async function createEvent(eventData) {
    const newEvent = sanitizeForFirestore({
      nome: eventData.nome || '',
      local: eventData.local || '',
      dataInicio: eventData.dataInicio || '',
      dataFim: eventData.dataFim || '',
      descricao: eventData.descricao || '',
      ativo: eventData.ativo ?? true,
      criadoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString()
    });

    if (isConnected && db) {
      try {
        const docRef = await db.collection('eventos').add(newEvent);
        newEvent.id = docRef.id;
        const local = getLocalEvents();
        local.push(newEvent);
        saveLocalEvents(local);
        return newEvent;
      } catch (err) {
        console.error('Erro ao criar evento no Firebase:', err);
        throw err;
      }
    }

    newEvent.id = 'evt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const local = getLocalEvents();
    local.push(newEvent);
    saveLocalEvents(local);
    return newEvent;
  }

  async function updateEvent(id, eventData) {
    const updatePayload = sanitizeForFirestore({
      nome: eventData.nome || '',
      local: eventData.local || '',
      dataInicio: eventData.dataInicio || '',
      dataFim: eventData.dataFim || '',
      descricao: eventData.descricao || '',
      ativo: eventData.ativo ?? true,
      atualizadoEm: new Date().toISOString()
    });

    if (isConnected && db) {
      try {
        await db.collection('eventos').doc(id).update(updatePayload);
      } catch (err) {
        console.error('Erro ao atualizar evento no Firebase:', err);
        throw err;
      }
    }

    const local = getLocalEvents().map(e => (e.id === id ? { ...e, ...updatePayload } : e));
    saveLocalEvents(local);
    return { id, ...updatePayload };
  }

  async function deleteEvent(id) {
    if (isConnected && db) {
      try {
        await db.collection('eventos').doc(id).delete();
        const mealDocs = await db.collection('refeicoes').where('eventoId', '==', id).get();
        const batch = db.batch();
        mealDocs.forEach(doc => batch.delete(doc.ref));
        await batch.commit();
      } catch (err) {
        console.error('Erro ao excluir evento no Firebase:', err);
        throw err;
      }
    }

    const local = getLocalEvents().filter(e => e.id !== id);
    saveLocalEvents(local);

    const localMeals = getLocalMeals().filter(m => m.eventoId !== id);
    saveLocalMeals(localMeals);
    return true;
  }

  // ==========================================
  // OPERAÇÕES DE REFEIÇÕES (CRUD)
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

  async function getMealsByEvent(eventoId) {
    if (isConnected && db) {
      try {
        let query = db.collection('refeicoes');
        if (eventoId) {
          query = query.where('eventoId', '==', eventoId);
        }
        const snapshot = await query.get();
        const meals = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        meals.sort((a, b) => {
          const dateCompare = (a.data || '').localeCompare(b.data || '');
          if (dateCompare !== 0) return dateCompare;
          const orderA = a.ordemRefeicao ?? getMealOrder(a.refeicao);
          const orderB = b.ordemRefeicao ?? getMealOrder(b.refeicao);
          return orderA - orderB;
        });

        const allLocal = getLocalMeals().filter(m => (eventoId ? m.eventoId !== eventoId : false));
        saveLocalMeals([...allLocal, ...meals]);

        return meals;
      } catch (err) {
        console.warn('Erro ao buscar refeições do Firebase, usando cache local:', err);
      }
    }

    let local = getLocalMeals();
    if (eventoId) {
      local = local.filter(m => m.eventoId === eventoId);
    }

    return local.sort((a, b) => {
      const dateCompare = (a.data || '').localeCompare(b.data || '');
      if (dateCompare !== 0) return dateCompare;
      const orderA = a.ordemRefeicao ?? getMealOrder(a.refeicao);
      const orderB = b.ordemRefeicao ?? getMealOrder(b.refeicao);
      return orderA - orderB;
    });
  }

  async function createMeal(mealData) {
    const newMeal = sanitizeForFirestore({
      eventoId: mealData.eventoId || '',
      data: mealData.data || '',
      refeicao: mealData.refeicao || 'Café',
      ordemRefeicao: getMealOrder(mealData.refeicao),
      contagemRefeitorio: Number(mealData.contagemRefeitorio) || 0,
      contagemGastronomia: Number(mealData.contagemGastronomia) || 0,
      totalContratado: Number(mealData.totalContratado) || 0,
      cardapioOk: Boolean(mealData.cardapioOk),
      anotacoes: mealData.anotacoes || '',
      fotos: Array.isArray(mealData.fotos) ? mealData.fotos.map(sanitizeForFirestore) : [],
      criadoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString()
    });

    if (isConnected && db) {
      try {
        const docRef = await db.collection('refeicoes').add(newMeal);
        newMeal.id = docRef.id;
        const local = getLocalMeals();
        local.push(newMeal);
        saveLocalMeals(local);
        return newMeal;
      } catch (err) {
        console.error('Erro ao salvar refeição no Firebase:', err);
        throw err;
      }
    }

    newMeal.id = 'meal_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const local = getLocalMeals();
    local.push(newMeal);
    saveLocalMeals(local);
    return newMeal;
  }

  async function updateMeal(id, mealData) {
    const updatePayload = sanitizeForFirestore({
      eventoId: mealData.eventoId || '',
      data: mealData.data || '',
      refeicao: mealData.refeicao || 'Café',
      ordemRefeicao: getMealOrder(mealData.refeicao),
      contagemRefeitorio: Number(mealData.contagemRefeitorio) || 0,
      contagemGastronomia: Number(mealData.contagemGastronomia) || 0,
      totalContratado: Number(mealData.totalContratado) || 0,
      cardapioOk: Boolean(mealData.cardapioOk),
      anotacoes: mealData.anotacoes || '',
      fotos: Array.isArray(mealData.fotos) ? mealData.fotos.map(sanitizeForFirestore) : [],
      atualizadoEm: new Date().toISOString()
    });

    if (isConnected && db) {
      try {
        await db.collection('refeicoes').doc(id).update(updatePayload);
      } catch (err) {
        console.error('Erro ao atualizar refeição no Firebase:', err);
        throw err;
      }
    }

    const local = getLocalMeals().map(m => (m.id === id ? { ...m, ...updatePayload } : m));
    saveLocalMeals(local);
    return { id, ...updatePayload };
  }

  async function deleteMeal(id) {
    if (isConnected && db) {
      try {
        await db.collection('refeicoes').doc(id).delete();
      } catch (err) {
        console.error('Erro ao excluir refeição no Firebase:', err);
        throw err;
      }
    }

    const local = getLocalMeals().filter(m => m.id !== id);
    saveLocalMeals(local);
    return true;
  }

  return {
    init,
    firebaseConfig,
    isConnected: () => isConnected,
    compressImage,
    uploadPhoto,
    sanitize: sanitizeForFirestore,
    clearLocalData,
    getUserRole,
    getEvents,
    createEvent,
    updateEvent,
    deleteEvent,
    getMealsByEvent,
    createMeal,
    updateMeal,
    deleteMeal,
    getMealOrder
  };
})();

// Inicialização automática ao carregar e compatibilidade com aliases legados
if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    FirebaseService.init();
  });

  window.FirebaseService = FirebaseService;
  window.FirebaseAppModule = FirebaseService; // Alias compatível
}
