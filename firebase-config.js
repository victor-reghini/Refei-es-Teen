/**
 * firebase-config.js (Legado / Wrapper de Compatibilidade)
 * Redireciona para js/firebase-service.js
 */
if (typeof window !== 'undefined' && window.FirebaseService) {
  window.FirebaseAppModule = window.FirebaseService;
}
