/**
 * ui-utils.js
 * Módulo de Utilitários de Interface (UI)
 * Responsabilidade: Feedback visual (Toasts), Modais, Lightbox, Formatadores e Mapeamentos visuais.
 */

const UIUtils = (() => {
  'use strict';

  /**
   * Exibe uma notificação toast flutuante na tela
   * @param {string} message - Mensagem a ser exibida
   * @param {'info'|'success'|'error'} type - Tipo do toast
   */
  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = 'toast';

    let icon = 'ℹ️';
    if (type === 'success') icon = '✅';
    if (type === 'error') icon = '❌';

    toast.innerHTML = `<span>${icon}</span> <span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3200);
  }

  /**
   * Confirma uma gravação, avisando quando ela ainda depende de internet
   * @param {boolean} confirmed - true se o servidor já recebeu
   * @param {string} message
   */
  function showSaved(confirmed, message) {
    if (confirmed) showToast(message, 'success');
    else showToast('Salvo neste aparelho. Será enviado assim que houver conexão.', 'info');
  }

  /**
   * Abre um modal pelo seu ID de elemento
   * @param {string} modalId 
   */
  function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('active');
  }

  /**
   * Fecha um modal pelo seu ID de elemento
   * @param {string} modalId 
   */
  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('active');
  }

  /**
   * Abre visualizador ampliado de imagem (Lightbox)
   * @param {string} url 
   * @param {string} fallbackUrl - Usada se a imagem não carregar (ex.: sem internet)
   */
  function openLightbox(url, fallbackUrl = '') {
    const img = document.getElementById('lightbox-img');
    const lightbox = document.getElementById('lightbox');
    if (img && lightbox) {
      img.onerror = () => {
        img.onerror = null;
        if (fallbackUrl) img.src = fallbackUrl;
      };
      img.src = url || fallbackUrl;
      lightbox.classList.add('active');
    }
  }

  /**
   * Fecha visualizador de imagem (Lightbox)
   */
  function closeLightbox() {
    const lightbox = document.getElementById('lightbox');
    if (lightbox) lightbox.classList.remove('active');
  }

  /**
   * Formata data YYYY-MM-DD para DD/MM/YYYY
   * @param {string} dateStr 
   * @returns {string}
   */
  function formatDateBR(dateStr) {
    if (!dateStr) return '';
    const parts = dateStr.split('T')[0].split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return dateStr;
  }

  /**
   * Data no formato YYYY-MM-DD, no fuso do aparelho (toISOString usaria UTC,
   * que no Brasil já é o dia seguinte a partir das 21h)
   * @param {number} daysFromToday
   * @returns {string}
   */
  function getLocalDateISO(daysFromToday = 0) {
    const d = new Date();
    d.setDate(d.getDate() + daysFromToday);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  }

  /**
   * Formata um instante ISO como "11/07 às 12:30", no fuso do aparelho
   * @param {string} isoStr
   * @returns {string}
   */
  function formatDateTimeBR(isoStr) {
    const d = new Date(isoStr);
    if (isNaN(d)) return '';
    const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return `${date} às ${time}`;
  }

  /**
   * Retorna o nome do dia da semana em português
   * @param {string} dateStr 
   * @returns {string}
   */
  function getWeekdayBR(dateStr) {
    if (!dateStr) return '';
    const date = new Date(dateStr + 'T12:00:00');
    const days = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    return days[date.getDay()] || '';
  }

  /**
   * Retorna ícone representativo do tipo de refeição
   * @param {string} meal 
   * @returns {string}
   */
  function getMealIcon(meal) {
    switch (meal) {
      case 'Café':
      case 'Café da Manhã': return '☕';
      case 'Almoço': return '🍲';
      case 'Lanche':
      case 'Lanche da Tarde': return '🥪';
      case 'Jantar': return '🍽️';
      case 'Ceia': return '🌙';
      default: return '🍴';
    }
  }

  /**
   * Retorna cor Hexadecimal para cada tipo de refeição
   * @param {string} meal 
   * @returns {string}
   */
  function getMealColorHex(meal) {
    switch (meal) {
      case 'Café':
      case 'Café da Manhã': return '#f59e0b';
      case 'Almoço': return '#4f46e5';
      case 'Lanche':
      case 'Lanche da Tarde': return '#10b981';
      case 'Jantar': return '#8b5cf6';
      case 'Ceia': return '#3b82f6';
      default: return '#64748b';
    }
  }

  /**
   * Retorna cor RGB [r, g, b] para cada tipo de refeição
   * @param {string} meal 
   * @returns {[number, number, number]}
   */
  function getMealColorRGB(meal) {
    switch (meal) {
      case 'Café':
      case 'Café da Manhã': return [245, 158, 11];
      case 'Almoço': return [79, 70, 229];
      case 'Lanche':
      case 'Lanche da Tarde': return [16, 185, 129];
      case 'Jantar': return [139, 92, 246];
      case 'Ceia': return [59, 130, 246];
      default: return [100, 116, 139];
    }
  }

  /**
   * Sanitiza caracteres HTML contra ataques XSS
   * @param {string} str 
   * @returns {string}
   */
  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  return {
    showToast,
    showSaved,
    openModal,
    closeModal,
    openLightbox,
    closeLightbox,
    formatDateBR,
    formatDateTimeBR,
    getLocalDateISO,
    getWeekdayBR,
    getMealIcon,
    getMealColorHex,
    getMealColorRGB,
    escapeHtml
  };
})();

// Disponibilização global para compatibilidade com templates
window.UIUtils = UIUtils;
window.showToast = UIUtils.showToast;
window.abrirModal = UIUtils.openModal;
window.fecharModal = UIUtils.closeModal;
window.abrirLightbox = UIUtils.openLightbox;
window.fecharLightbox = UIUtils.closeLightbox;
window.formatDateBR = UIUtils.formatDateBR;
window.getWeekdayBR = UIUtils.getWeekdayBR;
window.getMealIcon = UIUtils.getMealIcon;
window.getMealColorHex = UIUtils.getMealColorHex;
window.getMealColorRGB = UIUtils.getMealColorRGB;
window.escapeHtml = UIUtils.escapeHtml;
