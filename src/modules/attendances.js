import { icon } from '../utils/icons.js';
import { formatDate, escapeHTML, isNoShow, localDateStr, isoToLocalDateStr } from '../utils/helpers.js';
import { getAttendances, saveAttendance, getPatients, getAppointments, saveAppointment, getData, completeAttendanceProcess, savePatient, deleteAttendance, getCancelledAttendances, saveCancelledAttendance, getProceduresCatalog } from './store.js';
import { openModal, closeAllModals } from '../components/modal.js';
import { toast } from '../components/toast.js';

export function renderAttendances(container) {
  const attendances = getAttendances();

  // ─── Dashboard do Dia: agendamentos de hoje por status ───
  const todayStr = localDateStr();
  const todayAppts = getAppointments().filter(a => a.date === todayStr);
  const confirmedAppts = todayAppts.filter(a => a.status === 'confirmed');
  const pendingAppts = todayAppts.filter(a => a.status === 'pending');
  const completedAppts = todayAppts.filter(a => a.status === 'completed');

  const todayFormatted = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  container.innerHTML = `
    <div class="page-title-bar">
      <div><h2>Atendimentos em Aberto</h2><p>Gerencie os pacientes aguardando ou em atendimento na clínica</p></div>
      <div style="display:flex; gap:10px; align-items:center;">
        <button class="btn btn-secondary" id="viewCancelledBtn">${icon('xCircle', 16)} Cancelados</button>
        <button class="btn btn-primary" id="newAttendanceBtn">${icon('plus', 16)} Iniciar Atendimento</button>
      </div>
    </div>

    <!-- ─── Dashboard do Dia ─── -->
    <div class="att-dashboard-section">
      <div class="att-dashboard-header">
        <div class="att-dashboard-header-left">
          <div class="att-dashboard-icon-wrap">
            ${icon('calendar', 22)}
          </div>
          <div>
            <h3 class="att-dashboard-title">Painel do Dia</h3>
            <p class="att-dashboard-subtitle">${todayFormatted.charAt(0).toUpperCase() + todayFormatted.slice(1)} · ${todayAppts.length} agendamento${todayAppts.length !== 1 ? 's' : ''}</p>
          </div>
        </div>
      </div>

      <div class="att-dashboard-cards">
        <div class="att-dash-card att-dash-card--confirmed" id="dashCardConfirmed" role="button" tabindex="0" title="Ver pacientes confirmados">
          <div class="att-dash-card__icon-ring att-dash-card__icon-ring--confirmed">
            ${icon('check', 24)}
          </div>
          <div class="att-dash-card__count">${confirmedAppts.length}</div>
          <div class="att-dash-card__label">Confirmados</div>
          <div class="att-dash-card__hint">Clique para ver detalhes</div>
        </div>

        <div class="att-dash-card att-dash-card--pending" id="dashCardPending" role="button" tabindex="0" title="Ver pacientes pendentes">
          <div class="att-dash-card__icon-ring att-dash-card__icon-ring--pending">
            ${icon('clock', 24)}
          </div>
          <div class="att-dash-card__count">${pendingAppts.length}</div>
          <div class="att-dash-card__label">Pendentes</div>
          <div class="att-dash-card__hint">Clique para ver detalhes</div>
        </div>

        <div class="att-dash-card att-dash-card--completed" id="dashCardCompleted" role="button" tabindex="0" title="Ver pacientes concluídos">
          <div class="att-dash-card__icon-ring att-dash-card__icon-ring--completed">
            ${icon('activity', 24)}
          </div>
          <div class="att-dash-card__count">${completedAppts.length}</div>
          <div class="att-dash-card__label">Concluídos</div>
          <div class="att-dash-card__hint">Clique para ver detalhes</div>
        </div>
      </div>
    </div>
    <!-- ─── Fim Dashboard ─── -->

    <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px;">
      ${attendances.length === 0 ? `
        <div class="card" style="grid-column: 1 / -1; text-align: center; padding: 40px; color: var(--text-muted);">
          ${icon('activity', 48)}
          <h3 style="margin-top: 16px;">Nenhum atendimento em aberto</h3>
          <p>Clique em "Iniciar Atendimento" para registrar um paciente na clínica.</p>
        </div>
      ` : attendances.map(a => `
        <div class="card" style="display:flex; flex-direction:column; gap:12px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start;">
            <h3 style="font-size:1.1rem; font-weight:700;">${escapeHTML(a.patientName)}</h3>
            <span class="status-badge status-pending" style="font-size:0.7rem;">Em Andamento</span>
          </div>
          <div style="font-size:0.85rem; color:var(--text-muted); display:flex; flex-direction:column; gap:6px;">
            <div style="display:flex; align-items:center; gap:6px;">${icon('clock', 14)} Iniciado às ${new Date(a.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
            <div style="display:flex; align-items:center; gap:6px;">${icon('user', 14)} ${escapeHTML(a.dentist || 'Recepção')}</div>
            <div style="display:flex; align-items:center; gap:6px;">${icon('fileText', 14)} ${escapeHTML(a.procedure)}</div>
            <div style="display:flex; align-items:center; gap:6px;">${icon('dollar', 14)} R$ ${Number(a.value).toFixed(2).replace('.', ',')}</div>
          </div>
          <div style="margin-top:auto; display:flex; flex-wrap:wrap; gap:8px; padding-top:12px; border-top:1px solid var(--border-color);">
             <button class="btn btn-secondary btn-sm" onclick="location.hash='#/prontuario/${a.patientId}'">${icon('eye', 14)} Prontuário</button>
             <button class="btn btn-danger btn-sm cancel-att-btn" data-id="${a.id}">${icon('xCircle', 14)} Cancelar</button>
             <button class="btn btn-primary btn-sm finish-btn" style="flex:1 1 100%" data-id="${a.id}">${icon('check', 14)} Concluir</button>
          </div>
        </div>
      `).join('')}
    </div>
  `;

  // ─── Dashboard card click handlers ───
  container.querySelector('#dashCardConfirmed').addEventListener('click', () => {
    openDashboardPopup('Confirmados', confirmedAppts, 'confirmed');
  });
  container.querySelector('#dashCardPending').addEventListener('click', () => {
    openDashboardPopup('Pendentes', pendingAppts, 'pending');
  });
  container.querySelector('#dashCardCompleted').addEventListener('click', () => {
    openDashboardPopup('Concluídos', completedAppts, 'completed');
  });

  container.querySelector('#newAttendanceBtn').addEventListener('click', () => openNewAttendanceModal(container));

  // ─── Botão Cancelados ───
  container.querySelector('#viewCancelledBtn').addEventListener('click', () => openCancelledAttendancesModal());

  container.querySelectorAll('.finish-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const id = e.currentTarget.dataset.id;
      finishAttendance(id, container);
    });
  });

  // ─── Botões Cancelar Atendimento ───
  container.querySelectorAll('.cancel-att-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const id = e.currentTarget.dataset.id;
      openCancelAttendanceModal(id, container);
    });
  });
}

// ─── Modal de Cancelar Atendimento (com motivo) ───
function openCancelAttendanceModal(attendanceId, parentContainer) {
  const attendance = getAttendances().find(a => a.id === attendanceId);
  if (!attendance) return;

  const modal = openModal({
    title: 'Cancelar Atendimento',
    content: `
      <div class="cancel-att-modal">
        <div class="cancel-att-warning">
          <div class="cancel-att-warning-icon">${icon('alertCircle', 28)}</div>
          <div>
            <h4>Tem certeza que deseja cancelar?</h4>
            <p>O atendimento de <strong>${escapeHTML(attendance.patientName)}</strong> será cancelado e removido da lista de atendimentos em aberto.</p>
          </div>
        </div>
        <div class="cancel-att-details">
          <div class="cancel-att-detail-item">
            <span class="cancel-att-detail-label">${icon('user', 14)} Paciente</span>
            <span class="cancel-att-detail-value">${escapeHTML(attendance.patientName)}</span>
          </div>
          <div class="cancel-att-detail-item">
            <span class="cancel-att-detail-label">${icon('fileText', 14)} Procedimento</span>
            <span class="cancel-att-detail-value">${escapeHTML(attendance.procedure)}</span>
          </div>
          <div class="cancel-att-detail-item">
            <span class="cancel-att-detail-label">${icon('clock', 14)} Iniciado às</span>
            <span class="cancel-att-detail-value">${new Date(attendance.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        </div>
        <div class="form-group" style="margin-top:16px;">
          <label style="font-weight:600;margin-bottom:6px;display:block;">Motivo do Cancelamento *</label>
          <textarea id="cancelReason" rows="3" placeholder="Informe o motivo do cancelamento..." style="width:100%;resize:vertical;min-height:80px;"></textarea>
        </div>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" id="cancelModalCloseBtn">Voltar</button>
      <button class="btn btn-danger" id="confirmCancelBtn">${icon('xCircle', 16)} Confirmar Cancelamento</button>
    `
  });

  modal.querySelector('#cancelModalCloseBtn').addEventListener('click', () => {
    closeAllModals();
  });

  let isCancelling = false;
  modal.querySelector('#confirmCancelBtn').addEventListener('click', () => {
    if (isCancelling) return;
    const reason = modal.querySelector('#cancelReason').value.trim();
    if (!reason) {
      toast.error('Informe o motivo do cancelamento.');
      modal.querySelector('#cancelReason').focus();
      return;
    }
    isCancelling = true;

    // Save the cancelled attendance record
    saveCancelledAttendance({
      patientId: attendance.patientId,
      patientName: attendance.patientName,
      procedure: attendance.procedure,
      value: attendance.value,
      dentist: attendance.dentist,
      originalStartedAt: attendance.createdAt,
      reason: reason
    });

    // Remove from active attendances
    deleteAttendance(attendanceId);

    closeAllModals();
    toast.success('Atendimento cancelado com sucesso.');
    renderAttendances(parentContainer);
  });
}

// ─── Modal de Pacientes Cancelados ───
function openCancelledAttendancesModal() {
  const allCancelled = getCancelledAttendances();
  
  const modal = openModal({
    title: 'Atendimentos Cancelados',
    size: 'lg',
    content: `
      <div class="cancelled-att-viewer">
        <!-- Filtro por período -->
        <div class="cancelled-att-filters">
          <div class="cancelled-att-filter-tabs">
            <button class="cancelled-att-filter-tab active" data-filter="today">Hoje</button>
            <button class="cancelled-att-filter-tab" data-filter="week">Semana</button>
            <button class="cancelled-att-filter-tab" data-filter="month">Mês</button>
            <button class="cancelled-att-filter-tab" data-filter="custom">Dia Específico</button>
          </div>
          <div class="cancelled-att-date-picker" id="customDatePicker" style="display:none;">
            <input type="date" id="cancelledDateInput" class="cancelled-att-date-input" />
            <button class="btn btn-primary btn-sm" id="applyDateFilterBtn">${icon('search', 14)} Buscar</button>
          </div>
        </div>
        <!-- Lista de cancelados -->
        <div id="cancelledList" class="cancelled-att-list">
          ${renderCancelledList(allCancelled, 'today')}
        </div>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" onclick="document.querySelector('.modal-backdrop')?.remove()">Fechar</button>
    `
  });

  let currentFilter = 'today';

  // Filter tab clicks
  modal.querySelectorAll('.cancelled-att-filter-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      modal.querySelectorAll('.cancelled-att-filter-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentFilter = tab.dataset.filter;

      const datePicker = modal.querySelector('#customDatePicker');
      if (currentFilter === 'custom') {
        datePicker.style.display = 'flex';
      } else {
        datePicker.style.display = 'none';
        modal.querySelector('#cancelledList').innerHTML = renderCancelledList(allCancelled, currentFilter);
      }
    });
  });

  // Custom date filter
  modal.querySelector('#applyDateFilterBtn')?.addEventListener('click', () => {
    const dateVal = modal.querySelector('#cancelledDateInput').value;
    if (!dateVal) {
      toast.error('Selecione uma data.');
      return;
    }
    modal.querySelector('#cancelledList').innerHTML = renderCancelledList(allCancelled, 'custom', dateVal);
  });
}

function filterCancelledByPeriod(items, period, customDate) {
  const now = new Date();
  const todayStr = localDateStr(now);

  switch (period) {
    case 'today':
      return items.filter(c => isoToLocalDateStr(c.cancelledAt || c.createdAt) === todayStr);

    case 'week': {
      const startOfWeek = new Date(now);
      const dayOfWeek = startOfWeek.getDay();
      startOfWeek.setDate(startOfWeek.getDate() - dayOfWeek);
      startOfWeek.setHours(0, 0, 0, 0);
      return items.filter(c => {
        const d = new Date(c.cancelledAt || c.createdAt);
        return d >= startOfWeek && d <= now;
      });
    }

    case 'month': {
      const monthStr = todayStr.slice(0, 7);
      return items.filter(c => isoToLocalDateStr(c.cancelledAt || c.createdAt).slice(0, 7) === monthStr);
    }

    case 'custom':
      if (!customDate) return [];
      return items.filter(c => isoToLocalDateStr(c.cancelledAt || c.createdAt) === customDate);

    default:
      return items;
  }
}

function renderCancelledList(allCancelled, period, customDate) {
  const filtered = filterCancelledByPeriod(allCancelled, period, customDate);

  if (filtered.length === 0) {
    const periodLabels = {
      today: 'hoje',
      week: 'nesta semana',
      month: 'neste mês',
      custom: customDate ? `em ${customDate.split('-').reverse().join('/')}` : 'neste período'
    };
    return `
      <div class="cancelled-att-empty">
        ${icon('check', 40)}
        <h4>Nenhum cancelamento ${periodLabels[period] || ''}</h4>
        <p>Não há atendimentos cancelados para o período selecionado.</p>
      </div>
    `;
  }

  // Sort by most recent first
  const sorted = [...filtered].sort((a, b) => new Date(b.cancelledAt || b.createdAt) - new Date(a.cancelledAt || a.createdAt));

  return `
    <div class="cancelled-att-count">
      <span class="cancelled-att-count-badge">${sorted.length}</span>
      cancelamento${sorted.length !== 1 ? 's' : ''} encontrado${sorted.length !== 1 ? 's' : ''}
    </div>
    ${sorted.map(c => `
      <div class="cancelled-att-item">
        <div class="cancelled-att-item-header">
          <div class="cancelled-att-item-avatar">${escapeHTML(c.patientName).charAt(0).toUpperCase()}</div>
          <div class="cancelled-att-item-info">
            <div class="cancelled-att-item-name">${escapeHTML(c.patientName)}</div>
            <div class="cancelled-att-item-meta">
              <span>${icon('fileText', 12)} ${escapeHTML(c.procedure)}</span>
              <span>${icon('user', 12)} ${escapeHTML(c.dentist || 'Recepção')}</span>
              <span>${icon('dollar', 12)} R$ ${Number(c.value || 0).toFixed(2).replace('.', ',')}</span>
            </div>
          </div>
          <div class="cancelled-att-item-time">
            <div class="cancelled-att-item-date">${new Date(c.cancelledAt || c.createdAt).toLocaleDateString('pt-BR')}</div>
            <div class="cancelled-att-item-hour">${new Date(c.cancelledAt || c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
          </div>
        </div>
        <div class="cancelled-att-item-reason">
          <div class="cancelled-att-reason-label">${icon('messageCircle', 14)} Motivo:</div>
          <div class="cancelled-att-reason-text">${escapeHTML(c.reason)}</div>
        </div>
      </div>
    `).join('')}
  `;
}

// ─── Popup do Dashboard: lista de pacientes por status ───
function openDashboardPopup(title, appointments, statusKey) {
  const statusColors = {
    confirmed: { bg: 'rgba(0,196,140,.08)', border: '#00C48C', text: '#00C48C', label: 'Confirmado' },
    pending:   { bg: 'rgba(245,166,35,.08)', border: '#F5A623', text: '#D4880F', label: 'Pendente' },
    completed: { bg: 'rgba(30,111,217,.08)', border: '#1E6FD9', text: '#1E6FD9', label: 'Concluído' }
  };
  const sc = statusColors[statusKey] || statusColors.pending;

  const statusIcon = statusKey === 'confirmed' ? icon('check', 20) : statusKey === 'completed' ? icon('activity', 20) : icon('clock', 20);

  const modal = openModal({
    title: `Pacientes — ${title} Hoje`,
    size: 'lg',
    content: `
      <div class="att-popup-header-bar" style="display:flex;align-items:center;gap:12px;padding:12px 16px;background:${sc.bg};border-radius:var(--radius);margin-bottom:20px;border:1px solid ${sc.border}20;">
        <div style="display:flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:50%;background:${sc.border}18;color:${sc.text};">
          ${statusIcon}
        </div>
        <div>
          <div style="font-weight:700;font-size:1rem;color:${sc.text};">${appointments.length} ${title}</div>
          <div style="font-size:.8rem;color:var(--text-secondary);">Agendamentos para hoje · ${new Date().toLocaleDateString('pt-BR')}</div>
        </div>
      </div>
      ${appointments.length === 0 ? `
        <div style="text-align:center;padding:40px 20px;color:var(--text-muted);">
          ${icon('calendar', 40)}
          <p style="margin-top:12px;font-size:.9rem;">Nenhum agendamento ${title.toLowerCase()} para hoje.</p>
        </div>
      ` : `
        <div class="att-popup-patient-list">
          ${[...appointments].sort((a, b) => (a.time || '').localeCompare(b.time || '')).map(a => `
            <div class="att-popup-patient-item" data-patient-id="${a.patientId}">
              <div class="att-popup-patient-avatar">${escapeHTML(a.patientName).charAt(0).toUpperCase()}</div>
              <div class="att-popup-patient-info">
                <a href="#/prontuario/${a.patientId}" class="att-popup-patient-name">${escapeHTML(a.patientName)}</a>
                <div class="att-popup-patient-details">
                  <span>${icon('clock', 12)} ${a.time}</span>
                  <span>${icon('fileText', 12)} ${escapeHTML(a.procedure)}</span>
                  <span>${icon('user', 12)} ${escapeHTML(a.dentist)}</span>
                </div>
              </div>
              ${isNoShow(a, new Date()) ? `<span class="status-badge status-cancelled" style="font-size:.7rem;flex-shrink:0;">Faltou</span>` : `<span class="status-badge status-${a.status}" style="font-size:.7rem;flex-shrink:0;">${sc.label}</span>`}
            </div>
          `).join('')}
        </div>
      `}
    `,
    footer: `
      <button class="btn btn-secondary" onclick="document.querySelector('.modal-backdrop')?.remove()">Fechar</button>
    `
  });

  // Clicking a patient name navigates to profile and closes modal
  modal.querySelectorAll('.att-popup-patient-name').forEach(link => {
    link.addEventListener('click', () => {
      closeAllModals();
    });
  });
}

function openNewAttendanceModal(parentContainer) {
  const patients = getPatients().filter(p => p.status === 'active');
  const catalog = getProceduresCatalog();
  const todayAppts = getAppointments().filter(a => a.date === localDateStr() && !['completed', 'cancelled'].includes(a.status));
  const dentists = getData().settings?.dentists || [];

  const modal = openModal({
    title: 'Iniciar Atendimento',
    content: `
      <div class="tabs" style="margin-bottom:16px;">
        <button class="tab-btn active" id="tabAgendados">Agendados de Hoje</button>
        <button class="tab-btn" id="tabAvulso">Novo (Avulso)</button>
      </div>

      <div id="contentAgendados">
        ${todayAppts.length === 0 ? `<p style="color:var(--text-muted);font-size:.85rem;text-align:center;padding:20px 0;">Não há agendamentos pendentes para hoje.</p>` : `
          <div style="display:flex;flex-direction:column;gap:8px;max-height:300px;overflow-y:auto;">
            ${todayAppts.map(a => `
              <div class="card" style="padding:12px;cursor:pointer;border:1px solid var(--border);" onclick="startScheduledAppt('${a.id}')">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <div>
                    <h4 style="font-weight:600;margin-bottom:4px;">${a.time} - ${escapeHTML(a.patientName)}</h4>
                    <div style="font-size:.8rem;color:var(--text-muted);">${escapeHTML(a.procedure)} · ${escapeHTML(a.dentist)}</div>
                  </div>
                  <button class="btn btn-primary btn-sm">Iniciar</button>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>

      <div id="contentAvulso" style="display:none;">
        <div class="form-group" style="margin-bottom:16px;">
          <label>Paciente *</label>
          <div style="display:flex; gap:8px;">
            <div id="patientSelectWrapper" style="flex:1; display:block;">
              <select id="attPatient" style="width:100%;">
                <option value="">Selecione um paciente cadastrado...</option>
                ${patients.map(p => `<option value="${p.id}">${escapeHTML(p.name)}</option>`).join('')}
              </select>
            </div>
            <div id="patientInputWrapper" style="flex:1; display:none;">
              <input type="text" id="attPatientName" placeholder="Nome do paciente avulso" style="width:100%;" />
            </div>
            <button class="btn btn-secondary" id="toggleAvulsoModeBtn" type="button">${icon('user', 16)} Avulso</button>
          </div>
        </div>
        <div class="form-row" style="margin-bottom:16px;">
          <div class="form-group">
            <label>Procedimento *</label>
            <select id="attProc">
              <option value="">Selecione...</option>
              ${catalog.map(p => `<option value="${escapeHTML(p.name)}" data-price="${p.defaultPrice || 0}">${escapeHTML(p.name)}${p.defaultPrice > 0 ? ` (R$ ${Number(p.defaultPrice).toFixed(0)})` : ''}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Dentista *</label>
            <select id="attDentist">
              <option value="Recepção">Nenhum (Recepção)</option>
              ${dentists.map(d => `<option value="${d.name}">${d.name}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label>Valor Cobrado (R$) *</label>
          <input type="number" id="attValue" step="0.01" min="0" placeholder="0,00" />
        </div>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" onclick="document.querySelector('.modal-backdrop')?.remove()">Cancelar</button>
      <button class="btn btn-primary" id="startAttBtn" style="display:none;">Iniciar Atendimento</button>
    `
  });

  const tabAgendados = modal.querySelector('#tabAgendados');
  const tabAvulso = modal.querySelector('#tabAvulso');
  const contentAgendados = modal.querySelector('#contentAgendados');
  const contentAvulso = modal.querySelector('#contentAvulso');
  const startAttBtn = modal.querySelector('#startAttBtn');

  tabAgendados.onclick = () => {
    tabAgendados.classList.add('active'); tabAvulso.classList.remove('active');
    contentAgendados.style.display = 'block'; contentAvulso.style.display = 'none';
    startAttBtn.style.display = 'none';
  };
  tabAvulso.onclick = () => {
    tabAvulso.classList.add('active'); tabAgendados.classList.remove('active');
    contentAvulso.style.display = 'block'; contentAgendados.style.display = 'none';
    startAttBtn.style.display = 'block';
  };

  window.startScheduledAppt = (id) => {
    const appt = todayAppts.find(a => a.id === id);
    if (!appt) return;
    
    if (isAvulsoMode) {
      modal.querySelector('#toggleAvulsoModeBtn').click();
    }
    
    const patSelect = modal.querySelector('#attPatient');
    if (appt.patientId && !patSelect.querySelector(`option[value="${appt.patientId}"]`)) {
      const opt = document.createElement('option');
      opt.value = appt.patientId;
      opt.textContent = appt.patientName || 'Paciente';
      patSelect.appendChild(opt);
    }
    patSelect.value = appt.patientId;
    modal.querySelector('#attProc').value = appt.procedure;
    
    const dentistSelect = modal.querySelector('#attDentist');
    if (dentistSelect.querySelector(`option[value="${appt.dentist}"]`)) {
      dentistSelect.value = appt.dentist;
    }
    if (appt.value) {
      modal.querySelector('#attValue').value = appt.value;
    }
    
    modal.dataset.appointmentId = appt.id;
    
    tabAvulso.onclick();
    toast.info('Confirme o valor para iniciar.');
    modal.querySelector('#attValue').focus();
  };

  let isAvulsoMode = false;
  modal.querySelector('#toggleAvulsoModeBtn').addEventListener('click', (e) => {
    isAvulsoMode = !isAvulsoMode;
    const selectWrap = modal.querySelector('#patientSelectWrapper');
    const inputWrap = modal.querySelector('#patientInputWrapper');
    const btn = e.currentTarget;
    if (isAvulsoMode) {
      selectWrap.style.display = 'none';
      inputWrap.style.display = 'block';
      btn.innerHTML = `${icon('list', 16)} Lista`;
      btn.classList.replace('btn-secondary', 'btn-primary');
    } else {
      selectWrap.style.display = 'block';
      inputWrap.style.display = 'none';
      btn.innerHTML = `${icon('user', 16)} Avulso`;
      btn.classList.replace('btn-primary', 'btn-secondary');
    }
  });

  modal.querySelector('#attProc').addEventListener('change', (e) => {
    const price = Number(e.target.selectedOptions[0]?.dataset?.price || 0);
    const valEl = modal.querySelector('#attValue');
    if (price > 0 && !valEl.value) {
      valEl.value = price.toFixed(2);
    }
  });

  let isStartingAtt = false;
  modal.querySelector('#startAttBtn').addEventListener('click', () => {
    if (isStartingAtt) return;
    let patientId = modal.querySelector('#attPatient').value;
    let patientName = '';
    const procedure = modal.querySelector('#attProc').value;
    const value = modal.querySelector('#attValue').value;
    const dentist = modal.querySelector('#attDentist').value;

    if (isAvulsoMode) {
      patientName = modal.querySelector('#attPatientName').value.trim();
      if (!patientName || !procedure || value === '' || Number(value) < 0) {
        toast.error('Preencha todos os campos obrigatórios (Nome, Procedimento e Valor)');
        return;
      }
      isStartingAtt = true;
      const newPatient = savePatient({ 
        name: patientName, 
        status: 'active',
        tags: ['Avulso'],
        notes: 'Cadastrado automaticamente via atendimento avulso.'
      });
      patientId = newPatient.id;
    } else {
      if (!patientId || !procedure || value === '' || Number(value) < 0) {
        toast.error('Preencha todos os campos obrigatórios (Paciente, Procedimento e Valor)');
        return;
      }
      isStartingAtt = true;
      const patient = getPatients().find(p => p.id === patientId);
      patientName = patient ? patient.name : 'Desconhecido';
    }

    saveAttendance({
      patientId,
      patientName: patientName,
      procedure,
      value: Number(value),
      dentist
    });
    
    if (modal.dataset.appointmentId) {
      const appt = todayAppts.find(a => a.id === modal.dataset.appointmentId);
      if (appt) saveAppointment({ ...appt, status: 'completed' });
    }

    closeAllModals();
    toast.success('Atendimento iniciado!');
    renderAttendances(parentContainer);
  });
}

function finishAttendance(id, parentContainer) {
  const attendance = getAttendances().find(a => a.id === id);
  if (!attendance) return;

  const methods = ['PIX', 'Cartão Crédito', 'Cartão Débito', 'Dinheiro', 'Boleto', 'Convênio'];
  let isFinishing = false;

  const modal = openModal({
    title: 'Concluir Atendimento',
    content: `
      <p style="margin-bottom:14px;color:var(--text-secondary);font-size:.9rem;">
        Confirmar conclusão do atendimento de <strong style="color:var(--text)">${escapeHTML(attendance.patientName)}</strong>
        (${escapeHTML(attendance.procedure)} — <strong>R$ ${Number(attendance.value || 0).toFixed(2).replace('.', ',')}</strong>)?
      </p>
      <div class="form-group">
        <label>Forma de Pagamento (Financeiro)</label>
        <select id="finishAttMethod">
          ${methods.map(m => `<option value="${m}">${m}</option>`).join('')}
        </select>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" id="cancelFinishAttBtn">Cancelar</button>
      <button class="btn btn-primary" id="confirmFinishAttBtn">${icon('check', 16)} Concluir e Lançar</button>
    `
  });

  modal.querySelector('#cancelFinishAttBtn').onclick = () => modal.remove();
  modal.querySelector('#confirmFinishAttBtn').onclick = () => {
    if (isFinishing) return;
    isFinishing = true;
    const method = modal.querySelector('#finishAttMethod').value || 'PIX';
    if (completeAttendanceProcess(id, 0, method)) {
      closeAllModals();
      toast.success('Atendimento concluído e financeiro atualizado!');
      renderAttendances(parentContainer);
    } else {
      closeAllModals();
      renderAttendances(parentContainer);
    }
  };
}
