import { RIFA_CONFIG } from '../config/rifa.config.js';
import {
  fetchNumbersStatus,
  fetchReservationStatus,
  submitReservation
} from './api.js';
import {
  buildPixCopyPasteForReservation,
  buildWhatsAppUrl,
  formatCurrencyBRL,
  formatDateTimeBR,
  formatNumberList,
  formatPhoneBR,
  formatRaffleNumber,
  formatRemainingTime,
  pickRandomAvailableNumbers,
  validateReservationInput
} from './domain.js';

const STORAGE_KEY = 'brick_rifa_active_reservation_v1';
const PAGE_SIZE = 100;
const REFRESH_INTERVAL_MS = 10000;
const RESERVATION_STATUS_POLL_MS = 8000;

const state = {
  step: 1,
  isLoading: true,
  isSubmitting: false,
  reservedSet: new Set(),
  paidSet: new Set(),
  selectedSet: new Set(),
  activeRange: '0', // índice da página ('0'..'9') ou 'all'
  statusFilter: 'all', // 'all' | 'available'
  highlightedNumber: null,
  lastUpdatedIso: null,
  activeReservation: null,
  countdownTimerId: null,
  pollTimerId: null,
  reservationPollTimerId: null,
  popupCloseTimerId: null
};

const el = {};

function cacheElements() {
  el.headerLogo = document.getElementById('header-logo');
  el.headerAppName = document.getElementById('header-app-name');
  el.headerTitle = document.getElementById('header-title');
  el.stepperItems = Array.from(document.querySelectorAll('#stepper .step-pill'));
  el.refreshBtn = document.getElementById('refresh-btn');

  el.step1 = document.getElementById('step-1');
  el.step2 = document.getElementById('step-2');
  el.step3 = document.getElementById('step-3');

  el.step1Heading = document.getElementById('step1-heading');
  el.step1Subtitle = document.getElementById('step1-subtitle');
  el.priceBadge = document.getElementById('price-badge');
  el.countDisponiveis = document.getElementById('count-disponiveis');
  el.sheetStatusBanner = document.getElementById('sheet-status-banner');

  el.randomQtyInput = document.getElementById('random-qty-input');
  el.randomSelectBtn = document.getElementById('random-select-btn');
  el.randomBtnLabel = document.getElementById('random-btn-label');
  el.jumpNumberInput = document.getElementById('jump-number-input');
  el.jumpNumberBtn = document.getElementById('jump-number-btn');
  el.filterChips = Array.from(document.querySelectorAll('.filter-chip'));
  el.lastUpdatedText = document.getElementById('last-updated-text');
  el.clearSelectionBtn = document.getElementById('clear-selection-btn');
  el.selectionFeedback = document.getElementById('selection-feedback');

  el.rangeTabs = document.getElementById('range-tabs');
  el.gridLoadingSkeleton = document.getElementById('grid-loading-skeleton');
  el.numbersGrid = document.getElementById('numbers-grid');

  el.summaryCard = document.getElementById('summary-card');
  el.summaryQty = document.getElementById('summary-qty');
  el.summaryTotal = document.getElementById('summary-total');
  el.summaryPreview = document.getElementById('summary-numbers-preview');
  el.toggleDrawerBtn = document.getElementById('toggle-selected-drawer-btn');
  el.continueBtn = document.getElementById('continue-btn');
  el.continueBtnLabel = document.getElementById('continue-btn-label');
  el.summaryClearBtn = document.getElementById('summary-clear-btn');
  el.selectedChipsList = document.getElementById('selected-chips-list');

  el.backToStep1Btn = document.getElementById('back-to-step1-btn');
  el.backToStep1Label = document.getElementById('back-to-step1-label');
  el.step2Heading = document.getElementById('step2-heading');
  el.step2Subtitle = document.getElementById('step2-subtitle');
  el.reservationErrorAlert = document.getElementById('reservation-error-alert');
  el.step2Qty = document.getElementById('step2-qty');
  el.step2Numbers = document.getElementById('step2-numbers');
  el.step2Total = document.getElementById('step2-total');
  el.buyerForm = document.getElementById('buyer-form');
  el.buyerName = document.getElementById('buyer-name');
  el.buyerNameError = document.getElementById('buyer-name-error');
  el.buyerPhone = document.getElementById('buyer-phone');
  el.buyerPhoneError = document.getElementById('buyer-phone-error');
  el.step2ExpirationNote = document.getElementById('step2-expiration-note');
  el.submitReservationBtn = document.getElementById('submit-reservation-btn');
  el.submitBtnText = document.getElementById('submit-btn-text');

  el.confirmId = document.getElementById('confirm-id');
  el.confirmStatusBadge = document.getElementById('confirm-status-badge');
  el.countdownBox = document.getElementById('countdown-box');
  el.countdownTimer = document.getElementById('countdown-timer');
  el.countdownDeadline = document.getElementById('countdown-deadline');
  el.pixPaymentMount = document.getElementById('pix-payment-mount');
  el.confirmName = document.getElementById('confirm-name');
  el.confirmPhone = document.getElementById('confirm-phone');
  el.confirmQty = document.getElementById('confirm-qty');
  el.confirmNumbers = document.getElementById('confirm-numbers');
  el.confirmTotal = document.getElementById('confirm-total');
  el.confirmDatetime = document.getElementById('confirm-datetime');
  el.confirmIdDetail = document.getElementById('confirm-id-detail');
  el.confirmReminderText = document.getElementById('confirm-reminder-text');
  el.whatsappBtn = document.getElementById('whatsapp-btn');
  el.whatsappBtnLabel = document.getElementById('whatsapp-btn-label');
  el.confirmOrientationText = document.getElementById('confirm-orientation-text');
  el.confirmManualNote = document.getElementById('confirm-manual-note');
  el.newReservationBtn = document.getElementById('new-reservation-btn');

  el.popupModal = document.getElementById('reservation-popup-modal');
  el.popupTitle = document.getElementById('popup-title');
  el.popupSubtitle = document.getElementById('popup-subtitle');
  el.popupReservationId = document.getElementById('popup-reservation-id');
  el.popupBuyerName = document.getElementById('popup-buyer-name');
  el.popupNumbersList = document.getElementById('popup-numbers-list');
  el.popupTotalValue = document.getElementById('popup-total-value');
  el.popupPhotoMessage = document.getElementById('popup-photo-message');
  el.popupOkBtn = document.getElementById('popup-ok-btn');
  el.popupOkLabel = document.getElementById('popup-ok-label');
}

function applyStaticConfig() {
  document.title = `${RIFA_CONFIG.appName} — ${RIFA_CONFIG.tituloCabecalho}`;
  el.headerLogo.src = RIFA_CONFIG.logoPath;
  el.headerAppName.textContent = RIFA_CONFIG.appName;
  el.headerTitle.textContent = RIFA_CONFIG.tituloCabecalho;

  el.step1Heading.textContent = RIFA_CONFIG.textos.passo1Titulo;
  el.step1Subtitle.textContent = RIFA_CONFIG.textos.passo1Subtitulo;
  el.priceBadge.textContent = formatCurrencyBRL(RIFA_CONFIG.valorPorNumero);
  el.randomBtnLabel.textContent = RIFA_CONFIG.textos.botaoSortear;
  el.clearSelectionBtn.textContent = RIFA_CONFIG.textos.botaoLimparSelecao;
  el.continueBtnLabel.textContent = RIFA_CONFIG.textos.botaoContinuar;

  el.step2Heading.textContent = RIFA_CONFIG.textos.passo2Titulo;
  el.step2Subtitle.textContent = RIFA_CONFIG.textos.passo2Subtitulo;
  el.backToStep1Label.textContent = RIFA_CONFIG.textos.botaoVoltarSelecao;
  el.step2ExpirationNote.textContent = RIFA_CONFIG.textos.avisoExpiracao;

  el.confirmReminderText.textContent = RIFA_CONFIG.textos.lembreteWhatsApp;
  el.whatsappBtnLabel.textContent = RIFA_CONFIG.textos.botaoWhatsApp;
  el.confirmOrientationText.textContent = RIFA_CONFIG.textos.orientacaoConfirmacao;
  el.confirmManualNote.textContent = RIFA_CONFIG.textos.notaConfirmacaoManual;
  el.popupTitle.textContent = RIFA_CONFIG.textos.popupTitulo;
  el.popupSubtitle.textContent = RIFA_CONFIG.textos.popupSubtitulo;
  el.popupPhotoMessage.textContent = RIFA_CONFIG.textos.popupMensagemFoto;
  el.popupOkLabel.textContent = RIFA_CONFIG.textos.popupBotaoOk;

  el.randomQtyInput.max = String(RIFA_CONFIG.numeroFinal);
  el.jumpNumberInput.min = String(RIFA_CONFIG.numeroInicial);
  el.jumpNumberInput.max = String(RIFA_CONFIG.numeroFinal);
}

function getSortedSelectedNumbers() {
  return Array.from(state.selectedSet).sort((a, b) => a - b);
}

function getAvailableNumbers() {
  const available = [];
  for (let n = RIFA_CONFIG.numeroInicial; n <= RIFA_CONFIG.numeroFinal; n += 1) {
    if (!state.reservedSet.has(n) && !state.paidSet.has(n)) {
      available.push(n);
    }
  }
  return available;
}

function getNumberStatus(num) {
  if (state.paidSet.has(num)) return 'vendido';
  if (state.reservedSet.has(num)) return 'reservado';
  if (state.selectedSet.has(num)) return 'selecionado';
  return 'disponivel';
}

function setStep(nextStep) {
  state.step = nextStep;
  el.step1.classList.toggle('is-hidden', nextStep !== 1);
  el.step2.classList.toggle('is-hidden', nextStep !== 2);
  el.step3.classList.toggle('is-hidden', nextStep !== 3);
  el.refreshBtn.classList.toggle('is-hidden', nextStep !== 1);

  el.stepperItems.forEach((item) => {
    const stepVal = Number(item.dataset.step);
    const isActive = stepVal === nextStep;
    item.classList.toggle('is-active', isActive);
    item.classList.toggle('is-done', stepVal < nextStep);
    if (isActive) {
      item.setAttribute('aria-current', 'step');
    } else {
      item.removeAttribute('aria-current');
    }
  });

  if (nextStep === 2) {
    updateStep2Recap();
    clearReservationAlert();
  }

  // Limpa conteúdo Pix quando sai da etapa 3
  if (nextStep !== 3) {
    el.pixPaymentMount.innerHTML = '';
    stopCountdown();
    stopReservationStatusPolling();
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderRangeTabs() {
  const min = RIFA_CONFIG.numeroInicial;
  const max = RIFA_CONFIG.numeroFinal;
  const totalPages = Math.ceil((max - min + 1) / PAGE_SIZE);
  const frag = document.createDocumentFragment();

  for (let p = 0; p < totalPages; p += 1) {
    const start = min + p * PAGE_SIZE;
    const end = Math.min(max, start + PAGE_SIZE - 1);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'tab';
    btn.className = `range-tab${state.activeRange === String(p) ? ' is-active' : ''}`;
    btn.dataset.range = String(p);
    btn.setAttribute('aria-selected', state.activeRange === String(p) ? 'true' : 'false');
    btn.textContent = `${formatRaffleNumber(start)}–${formatRaffleNumber(end)}`;
    frag.appendChild(btn);
  }

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.role = 'tab';
  allBtn.className = `range-tab${state.activeRange === 'all' ? ' is-active' : ''}`;
  allBtn.dataset.range = 'all';
  allBtn.setAttribute('aria-selected', state.activeRange === 'all' ? 'true' : 'false');
  allBtn.textContent = `Todos (${formatRaffleNumber(min)}–${formatRaffleNumber(max)})`;
  frag.appendChild(allBtn);

  el.rangeTabs.innerHTML = '';
  el.rangeTabs.appendChild(frag);
}

function createNumberCellIcon(status) {
  if (status === 'selecionado') {
    return `<svg class="cell-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  if (status === 'reservado') {
    return `<svg class="cell-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 5v3.2l2 1.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
  }
  if (status === 'vendido') {
    return `<svg class="cell-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
  }
  return '';
}

function getVisibleRangeBounds() {
  const min = RIFA_CONFIG.numeroInicial;
  const max = RIFA_CONFIG.numeroFinal;
  if (state.activeRange === 'all') {
    return { start: min, end: max };
  }
  const pageIdx = Number(state.activeRange) || 0;
  const start = min + pageIdx * PAGE_SIZE;
  const end = Math.min(max, start + PAGE_SIZE - 1);
  return { start, end };
}

function renderNumbersGrid() {
  const { start, end } = getVisibleRangeBounds();
  const frag = document.createDocumentFragment();
  let renderedCount = 0;

  for (let n = start; n <= end; n += 1) {
    const status = getNumberStatus(n);
    if (
      state.statusFilter === 'available' &&
      status !== 'disponivel' &&
      status !== 'selecionado'
    ) {
      continue;
    }

    renderedCount += 1;
    const formatted = formatRaffleNumber(n);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `num-cell is-${status}${
      state.highlightedNumber === n ? ' is-highlighted' : ''
    }`;
    btn.dataset.num = String(n);

    if (status === 'reservado') {
      btn.disabled = true;
      btn.title = `Número ${formatted}: reservado (aguardando pagamento)`;
      btn.setAttribute('aria-label', `Número ${formatted}, reservado`);
    } else if (status === 'vendido') {
      btn.disabled = true;
      btn.title = `Número ${formatted}: vendido`;
      btn.setAttribute('aria-label', `Número ${formatted}, vendido`);
    } else if (status === 'selecionado') {
      btn.setAttribute('aria-pressed', 'true');
      btn.setAttribute('aria-label', `Número ${formatted}, selecionado`);
    } else {
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', `Número ${formatted}, disponível`);
    }

    btn.innerHTML = `<span class="cell-num">${formatted}</span>${createNumberCellIcon(
      status
    )}`;
    frag.appendChild(btn);
  }

  el.numbersGrid.innerHTML = '';
  if (renderedCount === 0) {
    const empty = document.createElement('div');
    empty.className = 'grid-empty-state';
    empty.textContent =
      'Nenhum número disponível nesta faixa. Tente outra faixa ou mude o filtro para "Todos".';
    el.numbersGrid.appendChild(empty);
  } else {
    el.numbersGrid.appendChild(frag);
  }
}

function renderCounters() {
  const total = RIFA_CONFIG.numeroFinal - RIFA_CONFIG.numeroInicial + 1;
  const reservados = state.reservedSet.size;
  const vendidos = state.paidSet.size;
  const disponiveis = Math.max(0, total - reservados - vendidos);

  el.countDisponiveis.textContent = String(disponiveis);

  if (state.lastUpdatedIso) {
    el.lastUpdatedText.textContent = `Atualizado em ${formatDateTimeBR(
      state.lastUpdatedIso
    )}`;
  }
}

function renderSummary() {
  const selected = getSortedSelectedNumbers();
  const qty = selected.length;
  const totalValue = qty * RIFA_CONFIG.valorPorNumero;

  el.summaryQty.textContent =
    qty === 1 ? '1 número' : `${qty} números`;
  el.summaryTotal.textContent = formatCurrencyBRL(totalValue);

  if (qty === 0) {
    el.summaryPreview.textContent = 'Selecione pelo menos 1 número para continuar';
    el.selectedChipsList.innerHTML =
      '<span class="chips-empty">Toque nos números ao lado para montar seu jogo.</span>';
  } else {
    const formattedList = formatNumberList(selected);
    el.summaryPreview.textContent = formattedList;

    const frag = document.createDocumentFragment();
    for (const num of selected) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'selected-chip';
      chip.dataset.removeNum = String(num);
      chip.title = `Remover número ${formatRaffleNumber(num)}`;
      chip.setAttribute(
        'aria-label',
        `Remover número ${formatRaffleNumber(num)}`
      );
      chip.innerHTML = `<span>${formatRaffleNumber(
        num
      )}</span><span aria-hidden="true">×</span>`;
      frag.appendChild(chip);
    }
    el.selectedChipsList.innerHTML = '';
    el.selectedChipsList.appendChild(frag);
  }

  const hasSelection = qty > 0;
  el.continueBtn.disabled = !hasSelection;
  el.clearSelectionBtn.disabled = !hasSelection;
  el.summaryClearBtn.disabled = !hasSelection;
}

function showSelectionFeedback(message) {
  if (!message) {
    el.selectionFeedback.classList.add('is-hidden');
    el.selectionFeedback.textContent = '';
    return;
  }
  el.selectionFeedback.textContent = message;
  el.selectionFeedback.classList.remove('is-hidden');
}

function showSheetBanner(message, type = 'error') {
  el.sheetStatusBanner.className = `status-banner is-${type}`;
  el.sheetStatusBanner.innerHTML = '';

  const textSpan = document.createElement('span');
  textSpan.textContent = message;
  el.sheetStatusBanner.appendChild(textSpan);

  if (type === 'error') {
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn btn-ghost btn-sm';
    retryBtn.textContent = 'Tentar novamente';
    retryBtn.addEventListener('click', () => loadNumbers({ showSkeleton: true }));
    el.sheetStatusBanner.appendChild(retryBtn);
  }
}

function hideSheetBanner() {
  el.sheetStatusBanner.className = 'status-banner is-hidden';
  el.sheetStatusBanner.innerHTML = '';
}

function applyServerStatus({ reserved = [], paid = [], updatedAt }) {
  state.reservedSet = new Set(reserved.map(Number));
  state.paidSet = new Set(paid.map(Number));
  state.lastUpdatedIso = updatedAt || new Date().toISOString();

  // Remove da seleção números que passaram a estar ocupados
  const dropped = [];
  for (const num of Array.from(state.selectedSet)) {
    if (state.reservedSet.has(num) || state.paidSet.has(num)) {
      state.selectedSet.delete(num);
      dropped.push(num);
    }
  }

  if (dropped.length > 0 && state.step === 1) {
    showSelectionFeedback(
      `Os números ${formatNumberList(
        dropped
      )} foram reservados ou pagos recentemente e saíram da sua seleção.`
    );
  }

  renderCounters();
  renderNumbersGrid();
  renderSummary();
}

async function loadNumbers({ showSkeleton = false } = {}) {
  state.isLoading = true;
  el.refreshBtn.classList.add('is-spinning');
  if (showSkeleton) {
    el.gridLoadingSkeleton.classList.remove('is-hidden');
  }

  try {
    const data = await fetchNumbersStatus();
    hideSheetBanner();
    applyServerStatus(data);
  } catch (err) {
    showSheetBanner(
      err.message || 'Falha ao consultar a planilha do Google Sheets.',
      'error'
    );
  } finally {
    state.isLoading = false;
    el.refreshBtn.classList.remove('is-spinning');
    el.gridLoadingSkeleton.classList.add('is-hidden');
  }
}

function toggleNumber(num) {
  const status = getNumberStatus(num);
  if (status === 'reservado' || status === 'vendido') {
    showSelectionFeedback(
      `O número ${formatRaffleNumber(num)} está ${status} e não pode ser selecionado.`
    );
    return;
  }

  if (state.selectedSet.has(num)) {
    state.selectedSet.delete(num);
  } else {
    if (
      RIFA_CONFIG.limitePorCompra != null &&
      state.selectedSet.size >= RIFA_CONFIG.limitePorCompra
    ) {
      showSelectionFeedback(
        `Você atingiu o limite máximo de ${RIFA_CONFIG.limitePorCompra} números por compra.`
      );
      return;
    }
    state.selectedSet.add(num);
  }

  showSelectionFeedback('');
  renderNumbersGrid();
  renderSummary();
}

function handleRandomSelection() {
  const requested = Number.parseInt(el.randomQtyInput.value, 10);
  if (!Number.isInteger(requested) || requested < 1) {
    showSelectionFeedback(
      'Informe uma quantidade válida (pelo menos 1 número) para sortear.'
    );
    el.randomQtyInput.focus();
    return;
  }

  const availableNotSelected = getAvailableNumbers().filter(
    (n) => !state.selectedSet.has(n)
  );

  if (availableNotSelected.length === 0) {
    showSelectionFeedback(
      'Não há mais números disponíveis para adicionar à sua seleção.'
    );
    return;
  }

  let effectiveRequest = requested;
  if (RIFA_CONFIG.limitePorCompra != null) {
    const remainingCapacity = Math.max(
      0,
      RIFA_CONFIG.limitePorCompra - state.selectedSet.size
    );
    effectiveRequest = Math.min(requested, remainingCapacity);
  }

  const pick = pickRandomAvailableNumbers(availableNotSelected, effectiveRequest);
  for (const n of pick.selected) {
    state.selectedSet.add(n);
  }

  renderNumbersGrid();
  renderSummary();

  if (pick.capped) {
    showSelectionFeedback(
      `Restam apenas ${pick.actualCount} números disponíveis. Selecionamos o máximo possível (${formatNumberList(
        pick.selected
      )}).`
    );
  } else {
    showSelectionFeedback(
      `${pick.actualCount} ${
        pick.actualCount === 1 ? 'número selecionado' : 'números selecionados'
      } aleatoriamente: ${formatNumberList(pick.selected)}.`
    );
  }
}

function handleClearSelection() {
  if (state.selectedSet.size === 0) return;
  state.selectedSet.clear();
  showSelectionFeedback('Seleção limpa.');
  renderNumbersGrid();
  renderSummary();
}

function handleJumpToNumber() {
  const target = Number.parseInt(el.jumpNumberInput.value, 10);
  const min = RIFA_CONFIG.numeroInicial;
  const max = RIFA_CONFIG.numeroFinal;

  if (!Number.isInteger(target) || target < min || target > max) {
    showSelectionFeedback(
      `Digite um número entre ${formatRaffleNumber(min)} e ${formatRaffleNumber(max)}.`
    );
    el.jumpNumberInput.focus();
    return;
  }

  const status = getNumberStatus(target);
  if (
    state.statusFilter === 'available' &&
    (status === 'reservado' || status === 'vendido')
  ) {
    state.statusFilter = 'all';
    el.filterChips.forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.filter === 'all');
    });
  }

  if (state.activeRange !== 'all') {
    const pageIndex = Math.floor((target - min) / PAGE_SIZE);
    state.activeRange = String(pageIndex);
    renderRangeTabs();
  }

  state.highlightedNumber = target;
  renderNumbersGrid();

  const targetBtn = el.numbersGrid.querySelector(`[data-num="${target}"]`);
  if (targetBtn) {
    targetBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
    targetBtn.focus({ preventScroll: true });
  }

  const statusDesc = {
    disponivel: 'está disponível (toque para selecionar)',
    selecionado: 'já está na sua seleção',
    reservado: 'está reservado aguardando pagamento',
    vendido: 'já foi vendido'
  }[status];
  showSelectionFeedback(`Número ${formatRaffleNumber(target)} ${statusDesc}.`);

  setTimeout(() => {
    if (state.highlightedNumber === target) {
      state.highlightedNumber = null;
      const btn = el.numbersGrid.querySelector(`[data-num="${target}"]`);
      if (btn) btn.classList.remove('is-highlighted');
    }
  }, 2600);
}

function updateStep2Recap() {
  const selected = getSortedSelectedNumbers();
  el.step2Qty.textContent = String(selected.length);
  el.step2Numbers.textContent = formatNumberList(selected);
  el.step2Total.textContent = formatCurrencyBRL(
    selected.length * RIFA_CONFIG.valorPorNumero
  );
}

function setFieldError(inputEl, errorEl, message) {
  errorEl.textContent = message || '';
  if (message) {
    inputEl.classList.add('has-error');
    inputEl.setAttribute('aria-invalid', 'true');
  } else {
    inputEl.classList.remove('has-error');
    inputEl.removeAttribute('aria-invalid');
  }
}

function clearReservationAlert() {
  el.reservationErrorAlert.classList.add('is-hidden');
  el.reservationErrorAlert.innerHTML = '';
}

function showReservationAlert(message, { showBackButton = false } = {}) {
  el.reservationErrorAlert.innerHTML = '';
  const p = document.createElement('p');
  p.style.margin = '0';
  p.textContent = message;
  el.reservationErrorAlert.appendChild(p);

  if (showBackButton) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-sm';
    btn.style.marginTop = '0.65rem';
    btn.textContent = 'Voltar para a grade e escolher outros';
    btn.addEventListener('click', () => setStep(1));
    el.reservationErrorAlert.appendChild(btn);
  }

  el.reservationErrorAlert.classList.remove('is-hidden');
}

async function handleFormSubmit(event) {
  event.preventDefault();
  if (state.isSubmitting) return;

  clearReservationAlert();
  const selected = getSortedSelectedNumbers();

  const validation = validateReservationInput(
    {
      nome: el.buyerName.value,
      contato: el.buyerPhone.value,
      numeros: selected
    },
    RIFA_CONFIG
  );

  setFieldError(el.buyerName, el.buyerNameError, validation.errors.nome);
  setFieldError(el.buyerPhone, el.buyerPhoneError, validation.errors.contato);

  if (validation.errors.numeros) {
    showReservationAlert(validation.errors.numeros, { showBackButton: true });
    return;
  }

  if (!validation.valid) {
    if (validation.errors.nome) {
      el.buyerName.focus();
    } else if (validation.errors.contato) {
      el.buyerPhone.focus();
    }
    return;
  }

  state.isSubmitting = true;
  el.submitReservationBtn.disabled = true;
  el.submitBtnText.textContent = 'Gravando reserva na planilha...';

  try {
    const response = await submitReservation(validation.sanitized);

    if (response.reserved || response.paid) {
      applyServerStatus({
        reserved: response.reserved,
        paid: response.paid,
        updatedAt: response.updatedAt
      });
    }

    state.selectedSet.clear();
    renderNumbersGrid();
    renderSummary();

    state.activeReservation = response.reservation;
    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(state.activeReservation)
      );
    } catch {
      // Ignora erro caso sessionStorage esteja indisponível
    }

    renderConfirmationStep(state.activeReservation);
    setStep(3);
    openReservationPopup(state.activeReservation);
  } catch (err) {
    if (err.code === 'NUMBERS_UNAVAILABLE') {
      if (err.reserved || err.paid) {
        applyServerStatus({
          reserved: err.reserved || [],
          paid: err.paid || [],
          updatedAt: new Date().toISOString()
        });
      } else {
        await loadNumbers();
      }

      if (Array.isArray(err.conflicts)) {
        for (const conflictNum of err.conflicts) {
          state.selectedSet.delete(Number(conflictNum));
        }
        renderNumbersGrid();
        renderSummary();
        updateStep2Recap();
      }

      showReservationAlert(err.message, { showBackButton: true });
    } else if (err.code === 'VALIDATION_ERROR' && err.errors) {
      setFieldError(el.buyerName, el.buyerNameError, err.errors.nome);
      setFieldError(el.buyerPhone, el.buyerPhoneError, err.errors.contato);
      showReservationAlert(err.message);
    } else {
      showReservationAlert(
        err.message ||
          'Não foi possível gravar sua reserva na planilha. Tente novamente.'
      );
    }
  } finally {
    state.isSubmitting = false;
    el.submitReservationBtn.disabled = false;
    el.submitBtnText.textContent = 'Confirmar reserva';
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPixSection(reservation) {
  const totalFormatted = formatCurrencyBRL(reservation.valorTotal);
  const pixCopiaECola = buildPixCopyPasteForReservation(reservation, RIFA_CONFIG);
  const copyPasteBtnLabel =
    RIFA_CONFIG.textos.botaoCopiarPixCopiaECola || 'Copiar Pix Copia e Cola';
  const copyPasteDoneLabel =
    RIFA_CONFIG.textos.botaoPixCopiaEColaCopiado || 'Pix Copia e Cola copiado!';

  el.pixPaymentMount.innerHTML = `
    <div class="pix-card">
      <div class="pix-header">
        <h3 class="pix-title">Pagamento via Pix</h3>
        <strong class="pix-amount">${escapeHtml(totalFormatted)}</strong>
      </div>

      ${
        pixCopiaECola
          ? `
        <div class="pix-copia-cola-box">
          <div class="pix-copia-cola-head">
            <span class="pix-key-label">Pix Copia e Cola</span>
            <span class="pix-auto-badge">Valor preenchido automaticamente</span>
          </div>
          <code id="pix-copia-cola-code" class="pix-copia-cola-code">${escapeHtml(
            pixCopiaECola
          )}</code>
          <button type="button" id="copy-pix-copia-cola-btn" class="btn btn-primary btn-block">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" fill="none" stroke="currentColor" stroke-width="2" />
            </svg>
            <span id="copy-pix-copia-cola-label">${escapeHtml(copyPasteBtnLabel)}</span>
          </button>
        </div>
      `
          : ''
      }

      <div class="pix-key-box">
        <div class="pix-key-meta">
          <span class="pix-key-label">Ou chave Pix (${escapeHtml(
            RIFA_CONFIG.pix.tipoChave
          )})</span>
          <strong class="pix-key-value">${escapeHtml(RIFA_CONFIG.pix.chave)}</strong>
        </div>
        <button type="button" id="copy-pix-btn" class="btn btn-ghost btn-sm">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" fill="none" stroke="currentColor" stroke-width="2" />
          </svg>
          <span id="copy-pix-label">${escapeHtml(
            RIFA_CONFIG.textos.botaoCopiarPix
          )}</span>
        </button>
      </div>
      <p class="pix-beneficiary">
        <strong>Beneficiário:</strong> ${escapeHtml(RIFA_CONFIG.pix.beneficiario)}
      </p>
      <p class="pix-instruction">${escapeHtml(RIFA_CONFIG.pix.instrucao)}</p>
    </div>
  `;

  const copyPasteBtn = document.getElementById('copy-pix-copia-cola-btn');
  const copyPasteLabel = document.getElementById('copy-pix-copia-cola-label');
  if (copyPasteBtn && copyPasteLabel && pixCopiaECola) {
    copyPasteBtn.addEventListener('click', async () => {
      await copyTextToClipboard(pixCopiaECola);
      copyPasteLabel.textContent = copyPasteDoneLabel;
      setTimeout(() => {
        copyPasteLabel.textContent = copyPasteBtnLabel;
      }, 2500);
    });
  }

  const copyBtn = document.getElementById('copy-pix-btn');
  const copyLabel = document.getElementById('copy-pix-label');
  if (copyBtn && copyLabel) {
    copyBtn.addEventListener('click', async () => {
      await copyTextToClipboard(RIFA_CONFIG.pix.chave);
      copyLabel.textContent = RIFA_CONFIG.textos.botaoPixCopiado;
      setTimeout(() => {
        copyLabel.textContent = RIFA_CONFIG.textos.botaoCopiarPix;
      }, 2500);
    });
  }
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback abaixo
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

function stopCountdown() {
  if (state.countdownTimerId) {
    clearInterval(state.countdownTimerId);
    state.countdownTimerId = null;
  }
}

function startCountdown(expiresAtIso) {
  stopCountdown();
  const expiresMs = Date.parse(expiresAtIso);
  if (Number.isNaN(expiresMs)) return;

  el.countdownDeadline.textContent = `Prazo limite: ${formatDateTimeBR(expiresMs)}`;

  const tick = () => {
    const remaining = expiresMs - Date.now();
    const status = formatRemainingTime(remaining);
    el.countdownTimer.textContent = status.formatted;
    el.countdownBox.classList.toggle('is-expired', status.expired);
    if (status.expired) {
      el.countdownDeadline.textContent =
        'O prazo de 2 horas terminou. Caso ainda não tenha pago, volte à grade para fazer uma nova reserva.';
      stopCountdown();
    }
  };

  tick();
  state.countdownTimerId = setInterval(tick, 1000);
}

function stopReservationStatusPolling() {
  if (state.reservationPollTimerId) {
    clearInterval(state.reservationPollTimerId);
    state.reservationPollTimerId = null;
  }
}

function updateConfirmStatusBadge(status, dataPagamento = '') {
  if (!el.confirmStatusBadge) return;
  const normalized = String(status || 'reservado').toLowerCase();

  el.confirmStatusBadge.classList.remove('is-pending', 'is-paid', 'is-cancelled');
  if (normalized === 'pago') {
    el.confirmStatusBadge.classList.add('is-paid');
    el.confirmStatusBadge.textContent = dataPagamento
      ? `✅ Pagamento confirmado em ${dataPagamento}!`
      : '✅ Pagamento confirmado! Seus números estão garantidos.';
    stopCountdown();
    el.countdownBox.classList.remove('is-expired');
    el.countdownTimer.textContent = 'Pago';
    el.countdownDeadline.textContent =
      'Pagamento confirmado pelo administrador na planilha.';
  } else if (normalized === 'cancelado' || normalized === 'expirado') {
    el.confirmStatusBadge.classList.add('is-cancelled');
    el.confirmStatusBadge.textContent =
      normalized === 'cancelado'
        ? '❌ Reserva cancelada pelo administrador.'
        : '⌛ Reserva expirada após 2 horas.';
    stopCountdown();
  } else {
    el.confirmStatusBadge.classList.add('is-pending');
    el.confirmStatusBadge.textContent = '⏳ Aguardando confirmação do pagamento';
  }
}

async function pollActiveReservationStatus() {
  const active = state.activeReservation;
  if (
    state.step !== 3 ||
    !active?.idReserva ||
    document.visibilityState !== 'visible'
  ) {
    return;
  }
  try {
    const res = await fetchReservationStatus(active.idReserva);
    if (res?.status && res.status !== active.status) {
      active.status = res.status;
      active.dataPagamento = res.dataPagamento || '';
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(active));
      } catch {
        // Ignora
      }
      updateConfirmStatusBadge(res.status, res.dataPagamento);
      if (res.status !== 'reservado') {
        stopReservationStatusPolling();
        loadNumbers({ showSkeleton: false });
      }
    }
  } catch {
    // Silencioso para não incomodar o usuário durante polling em segundo plano
  }
}

function startReservationStatusPolling() {
  stopReservationStatusPolling();
  if (!state.activeReservation?.idReserva) return;
  if (String(state.activeReservation.status || '').toLowerCase() !== 'reservado') {
    return;
  }
  state.reservationPollTimerId = setInterval(
    pollActiveReservationStatus,
    RESERVATION_STATUS_POLL_MS
  );
}

function openReservationPopup(reservation) {
  if (!el.popupModal || !reservation) return;
  if (state.popupCloseTimerId) {
    clearTimeout(state.popupCloseTimerId);
    state.popupCloseTimerId = null;
  }

  el.popupReservationId.textContent = reservation.idReserva;
  el.popupBuyerName.textContent = reservation.nome;
  el.popupTotalValue.textContent = formatCurrencyBRL(reservation.valorTotal);

  const nums = [...(reservation.numeros || [])]
    .map(Number)
    .filter((n) => Number.isInteger(n))
    .sort((a, b) => a - b);

  const frag = document.createDocumentFragment();
  for (const num of nums) {
    const pill = document.createElement('span');
    pill.className = 'popup-number-pill';
    pill.textContent = formatRaffleNumber(num);
    frag.appendChild(pill);
  }
  el.popupNumbersList.innerHTML = '';
  el.popupNumbersList.appendChild(frag);

  el.popupModal.classList.remove('is-hidden', 'is-closing');
  document.body.classList.add('has-popup-open');
  el.popupOkBtn.focus();
}

function closeReservationPopup() {
  if (!el.popupModal || el.popupModal.classList.contains('is-hidden')) return;
  el.popupModal.classList.add('is-closing');
  document.body.classList.remove('has-popup-open');

  state.popupCloseTimerId = setTimeout(() => {
    el.popupModal.classList.add('is-hidden');
    el.popupModal.classList.remove('is-closing');
    state.popupCloseTimerId = null;
  }, 190);
}

function renderConfirmationStep(reservation) {
  el.confirmId.textContent = reservation.idReserva;
  el.confirmIdDetail.textContent = reservation.idReserva;
  el.confirmName.textContent = reservation.nome;
  el.confirmPhone.textContent = formatPhoneBR(reservation.contato);
  el.confirmQty.textContent = String(reservation.quantidade);
  el.confirmNumbers.textContent = formatNumberList(reservation.numeros);
  el.confirmTotal.textContent = formatCurrencyBRL(reservation.valorTotal);
  el.confirmDatetime.textContent =
    reservation.dataHoraTexto || formatDateTimeBR(reservation.dataHoraIso);

  renderPixSection(reservation);
  startCountdown(reservation.expiresAtIso);
  updateConfirmStatusBadge(reservation.status, reservation.dataPagamento);
  startReservationStatusPolling();

  el.whatsappBtn.href = buildWhatsAppUrl(reservation, RIFA_CONFIG);
  el.whatsappBtnLabel.textContent = RIFA_CONFIG.textos.botaoWhatsApp;
}

function restoreSavedReservationIfValid() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    const expiresMs = Date.parse(saved?.expiresAtIso);
    if (!saved?.idReserva || Number.isNaN(expiresMs) || Date.now() >= expiresMs) {
      sessionStorage.removeItem(STORAGE_KEY);
      return false;
    }
    state.activeReservation = saved;
    renderConfirmationStep(saved);
    setStep(3);
    return true;
  } catch {
    return false;
  }
}

function handleNewReservation() {
  state.activeReservation = null;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignora
  }
  el.buyerForm.reset();
  setFieldError(el.buyerName, el.buyerNameError, '');
  setFieldError(el.buyerPhone, el.buyerPhoneError, '');
  setStep(1);
  loadNumbers({ showSkeleton: false });
}

function bindEvents() {
  el.refreshBtn.addEventListener('click', () => loadNumbers({ showSkeleton: false }));

  el.rangeTabs.addEventListener('click', (event) => {
    const tab = event.target.closest('.range-tab');
    if (!tab) return;
    state.activeRange = tab.dataset.range;
    renderRangeTabs();
    renderNumbersGrid();
  });

  el.filterChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      state.statusFilter = chip.dataset.filter;
      el.filterChips.forEach((c) => c.classList.toggle('is-active', c === chip));
      renderNumbersGrid();
    });
  });

  el.numbersGrid.addEventListener('click', (event) => {
    const btn = event.target.closest('.num-cell');
    if (!btn) return;
    const num = Number(btn.dataset.num);
    if (Number.isInteger(num)) {
      toggleNumber(num);
    }
  });

  el.selectedChipsList.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-remove-num]');
    if (!chip) return;
    const num = Number(chip.dataset.removeNum);
    if (state.selectedSet.has(num)) {
      state.selectedSet.delete(num);
      renderNumbersGrid();
      renderSummary();
    }
  });

  el.randomSelectBtn.addEventListener('click', handleRandomSelection);
  el.randomQtyInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleRandomSelection();
    }
  });

  el.jumpNumberBtn.addEventListener('click', handleJumpToNumber);
  el.jumpNumberInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleJumpToNumber();
    }
  });

  el.clearSelectionBtn.addEventListener('click', handleClearSelection);
  el.summaryClearBtn.addEventListener('click', handleClearSelection);

  el.toggleDrawerBtn.addEventListener('click', () => {
    const expanded = el.summaryCard.classList.toggle('is-expanded');
    el.toggleDrawerBtn.setAttribute('aria-expanded', String(expanded));
    el.toggleDrawerBtn.textContent = expanded ? 'Ocultar' : 'Ver';
  });

  el.continueBtn.addEventListener('click', () => {
    if (state.selectedSet.size === 0) {
      showSelectionFeedback('Selecione pelo menos um número para continuar.');
      return;
    }
    el.summaryCard.classList.remove('is-expanded');
    el.toggleDrawerBtn.setAttribute('aria-expanded', 'false');
    el.toggleDrawerBtn.textContent = 'Ver';
    setStep(2);
  });

  el.backToStep1Btn.addEventListener('click', () => setStep(1));

  // Limpa separadores comuns caso a pessoa cole "(27) 99731-7564"
  el.buyerPhone.addEventListener('input', () => {
    const cleaned = el.buyerPhone.value.replace(/[\s().+-]/g, '');
    if (cleaned !== el.buyerPhone.value) {
      el.buyerPhone.value = cleaned;
    }
    if (el.buyerPhoneError.textContent) {
      setFieldError(el.buyerPhone, el.buyerPhoneError, '');
    }
  });

  el.buyerName.addEventListener('input', () => {
    if (el.buyerNameError.textContent) {
      setFieldError(el.buyerName, el.buyerNameError, '');
    }
  });

  el.buyerForm.addEventListener('submit', handleFormSubmit);
  el.newReservationBtn.addEventListener('click', handleNewReservation);
  el.popupOkBtn.addEventListener('click', closeReservationPopup);
  document.addEventListener('keydown', (event) => {
    if (
      event.key === 'Escape' &&
      el.popupModal &&
      !el.popupModal.classList.contains('is-hidden')
    ) {
      closeReservationPopup();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (state.step === 1) {
        loadNumbers({ showSkeleton: false });
      } else if (state.step === 3) {
        pollActiveReservationStatus();
      }
    }
  });

  state.pollTimerId = setInterval(() => {
    if (document.visibilityState === 'visible' && state.step === 1 && !state.isLoading) {
      loadNumbers({ showSkeleton: false });
    }
  }, REFRESH_INTERVAL_MS);
}

function init() {
  cacheElements();
  applyStaticConfig();
  renderRangeTabs();
  renderNumbersGrid();
  renderSummary();
  bindEvents();

  restoreSavedReservationIfValid();
  loadNumbers({ showSkeleton: true });
}

init();
