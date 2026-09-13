/**
 * pdf-export.js (Legado / Wrapper de Compatibilidade)
 * Redireciona para js/pdf-service.js
 */
if (typeof window !== 'undefined' && window.PDFService) {
  window.MealReportPDF = window.PDFService;
}
