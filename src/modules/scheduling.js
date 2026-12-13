import { icon } from '../utils/icons.js';
import { formatDate, isToday, escapeHTML, isNoShow, localDateStr, toLocalDateKey, formatPhone } from '../utils/helpers.js';
import { getAppointments, saveAppointment, deleteAppointment, getPatients, getData, completeAppointmentProcess, getProceduresCatalog, getClinicInfo, getWaitingList, saveWaitingListItem, deleteWaitingListItem } from '../modules/store.js';
import { openModal, closeAllModals } from '../components/modal.js';
import { toast } from '../components/toast.js';

let viewDate = new Date();
let viewMode = 'month';
let filterDentist = 'all';

function timeToMinutes(t) {
  const [h, m] = String(t || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function findDentistConflict({ date, time, duration, dentist, ignoreId = null }) {
  if (!date || !time || !dentist) return null;
  const startA = timeToMinutes(time);
  const endA = startA + Math.max(15, Number(duration) || 60);
  const sameDay = getAppointments().filter(a =>
    a.id !== ignoreId &&
    a.status !== 'cancelled' &&
    toLocalDateKey(a.date) === toLocalDateKey(date) &&
    a.dentist === dentist
  );
  for (const b of sameDay) {
    const startB = timeToMinutes(b.time);
    const endB = startB + Math.max(15, Number(b.duration) || 60);
    if (startA < endB && endA > startB) {
      return b;
    }
  }
  return null;
}

export function renderScheduling(container) {
  const data = getData();
  const dentists = data.settings?.dentists || [];
  let appointments = getAppointments();
  const waitingCount = getWaitingList().filter(w => w.status === 'waiting').length;

  if (filterDentist !== 'all') {
    appointments = appointments.filter(a => a.dentist === filterDentist);
  }

  const y = viewDate.getFullYear(), m = viewDate.getMonth();
  const periodTitle = viewMode === 'month'
    ? viewDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
    : (() => {
      const s = new Date(viewDate); s.setDate(s.getDate() - s.getDay());
      const e = new Date(s); e.setDate(s.getDate() + 6);
      return `${s.getDate()}/${s.getMonth() + 1} — ${e.getDate()}/${e.getMonth() + 1}/${e.getFullYear()}`;
    })();

  container.innerHTML = `
    <div class="page-title-bar">
      <div><h2>Agendamento</h2><p>Gerencie consultas, remarcações, conflitos e lista de espera</p></div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <button class="btn btn-secondary" id="waitlistBtn">${icon('clock',16)} Lista de Espera ${waitingCount > 0 ? `<span class="badge" style="margin-left:4px;background:var(--primary);color:#fff;padding:1px 7px;border-radius:10px;font-size:.7rem">${waitingCount}</span>` : ''}</button>
        <button class="btn btn-secondary" id="faltasBtn" style="border-color:rgba(231,76,60,.3);color:var(--accent-danger);">${icon('alertCircle',16)} Faltas</button>
        <button class="btn btn-primary" id="newApptBtn">${icon('plus',16)} Nova Consulta</button>
      </div>
    </div>
    <div class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;flex-wrap:wrap;gap:10px">
        <div style="display:flex;align-items:center;gap:10px">
          <button class="btn btn-icon btn-secondary" id="prevPeriod" title="${viewMode === 'month' ? 'Mês anterior' : 'Semana anterior'}">${icon('chevronLeft',18)}</button>
          <h3 style="font-size:1.1rem;font-weight:700;text-transform:capitalize;min-width:190px;text-align:center">${periodTitle}</h3>
          <button class="btn btn-icon btn-secondary" id="nextPeriod" title="${viewMode === 'month' ? 'Próximo mês' : 'Próxima semana'}">${icon('chevronRight',18)}</button>
          <button class="btn btn-secondary btn-sm" id="todayBtn">Hoje</button>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <select id="dentistFilter" class="form-group" style="margin-bottom:0;padding:6px 10px;border-radius:var(--radius-sm);border:1px solid var(--border);">
            <option value="all" ${filterDentist === 'all' ? 'selected' : ''}>Todos os Dentistas</option>
            ${dentists.map(d => `<option value="${escapeHTML(d.name)}" ${filterDentist === d.name ? 'selected' : ''}>${escapeHTML(d.name)}</option>`).join('')}
          </select>
          <div style="display:flex;gap:4px">
            ${['month','week'].map(v => `<button class="btn btn-sm ${viewMode===v?'btn-primary':'btn-secondary'}" data-view="${v}">${v==='month'?'Mês':'Semana'}</button>`).join('')}
          </div>
        </div>
      </div>
      <div id="calendarView"></div>
    </div>
  `;

  container.querySelector('#prevPeriod').onclick = () => {
    viewDate = viewMode === 'month' ? new Date(y, m - 1, 1) : new Date(viewDate.getFullYear(), viewDate.getMonth(), viewDate.getDate() - 7);
    renderScheduling(container);
  };
  container.querySelector('#nextPeriod').onclick = () => {
    viewDate = viewMode === 'month' ? new Date(y, m + 1, 1) : new Date(viewDate.getFullYear(), viewDate.getMonth(), viewDate.getDate() + 7);
    renderScheduling(container);
  };
  container.querySelector('#todayBtn').onclick = () => { viewDate = new Date(); renderScheduling(container); };
  container.querySelector('#newApptBtn').onclick = () => openDateSelectionModal(container);
  container.querySelector('#faltasBtn').onclick = () => openFaltasModal();
  container.querySelector('#waitlistBtn').onclick = () => openWaitingListModal(container);
  container.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { viewMode = b.dataset.view; renderScheduling(container); }));

  const filterEl = container.querySelector('#dentistFilter');
  if (filterEl) {
    filterEl.addEventListener('change', (e) => {
      filterDentist = e.target.value;
      renderScheduling(container);
    });
  }

  const calView = document.getElementById('calendarView');
  if (viewMode === 'month') {
    renderMonthView(calView, appointments, y, m, container);
  } else {
    renderWeekView(calView, appointments, container);
  }

  // Se veio de "Agendar" dentro do Prontuário ou Recall, abre automaticamente o modal já com o paciente!
  const prefillPatId = sessionStorage.getItem('hscorp_prefill_appt_patient');
  if (prefillPatId) {
    sessionStorage.removeItem('hscorp_prefill_appt_patient');
    openApptForm({ patientId: prefillPatId }, container);
  }
}

function renderMonthView(calView, appointments, y, m, parentContainer) {
  const firstDay = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const daysInPrev = new Date(y, m, 0).getDate();
  const today = new Date();

  const days = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  let html = '<div class="calendar-grid">';
  days.forEach(d => { html += `<div class="calendar-header-cell">${d}</div>`; });

  for (let i = firstDay - 1; i >= 0; i--) {
    html += `<div class="calendar-cell other-month"><span class="day-num">${daysInPrev - i}</span></div>`;
  }

  const dentistsData = getData().settings?.dentists || [];

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dayAppts = appointments.filter(a => toLocalDateKey(a.date) === dateStr).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    const isTodayClass = (today.getFullYear() === y && today.getMonth() === m && today.getDate() === d) ? ' today' : '';

    html += `<div class="calendar-cell${isTodayClass}" data-date="${dateStr}">
      <span class="day-num">${d}</span>
      ${dayAppts.slice(0, 3).map(a => {
        const dentistObj = dentistsData.find(dt => dt.name === a.dentist);
        const photoHtml = (dentistObj && dentistObj.photo)
          ? `<img src="${dentistObj.photo}" style="width:16px;height:16px;border-radius:50%;object-fit:cover;vertical-align:middle;margin-right:4px;">`
          : '';
        return `<div class="cal-event ${a.status}" data-id="${a.id}" title="${a.time} - ${escapeHTML(a.patientName)}: ${escapeHTML(a.procedure)}">
          <div style="display:flex;align-items:center;">${photoHtml}<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${a.time} ${escapeHTML(a.patientName).split(' ')[0]}</span></div>
        </div>`;
      }).join('')}
      ${dayAppts.length > 3 ? `<div class="cal-more-btn" data-date="${dateStr}" style="font-size:.65rem;color:var(--text-muted);padding:2px 6px;margin-top:2px;cursor:pointer;background:var(--bg-lighter);border-radius:var(--radius-sm);text-align:center;" title="Ver todos os agendamentos deste dia">+${dayAppts.length - 3} mais</div>` : ''}
    </div>`;
  }

  const totalCells = firstDay + daysInMonth;
  const remaining = totalCells % 7 === 0 ? 0 : 7 - (totalCells % 7);
  for (let i = 1; i <= remaining; i++) {
    html += `<div class="calendar-cell other-month"><span class="day-num">${i}</span></div>`;
  }
  html += '</div>';
  calView.innerHTML = html;

  calView.querySelectorAll('.cal-event').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const appt = appointments.find(a => a.id === el.dataset.id);
      if (appt) openApptDetail(appt, parentContainer);
    });
  });

  calView.querySelectorAll('.cal-more-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const dateStr = btn.dataset.date;
      const dayAppts = appointments.filter(a => toLocalDateKey(a.date) === dateStr).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
      openDayAppointmentsModal(dateStr, dayAppts, parentContainer);
    });
  });

  calView.querySelectorAll('.calendar-cell:not(.other-month)').forEach(cell => {
    cell.addEventListener('dblclick', () => {
      openApptForm({ date: cell.dataset.date }, parentContainer);
    });
  });
}

function renderWeekView(calView, appointments, parentContainer) {
  const startOfWeek = new Date(viewDate);
  startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(startOfWeek);
    d.setDate(d.getDate() + i);
    days.push(d);
  }

  // Faixa ampliada 07h-21h (inclui dinamicamente qualquer horário fora do intervalo)
  const dayKeys = new Set(days.map(d => localDateStr(d)));
  const weekAppts = appointments.filter(a => dayKeys.has(toLocalDateKey(a.date)));
  let minHour = 7, maxHour = 21;
  weekAppts.forEach(a => {
    const h = parseInt(a.time, 10);
    if (!isNaN(h)) { minHour = Math.min(minHour, h); maxHour = Math.max(maxHour, h); }
  });
  const hours = Array.from({ length: maxHour - minHour + 1 }, (_, i) => minHour + i);
  const dentistsData = getData().settings?.dentists || [];

  calView.innerHTML = `
    <div style="font-size:.75rem;color:var(--text-muted);margin-bottom:8px">Dica: clique em qualquer horário livre para agendar diretamente.</div>
    <div style="overflow-x:auto">
      <table class="data-table" style="min-width:800px">
        <thead><tr><th style="width:65px">Hora</th>
          ${days.map(d => `<th style="text-align:center;${isToday(d)?'color:var(--primary);font-weight:700':''}">
            ${d.toLocaleDateString('pt-BR', { weekday: 'short' })} ${d.getDate()}/${d.getMonth()+1}
          </th>`).join('')}
        </tr></thead>
        <tbody>
          ${hours.map(h => {
            const hourStr = `${String(h).padStart(2, '0')}:00`;
            return `<tr>
              <td style="font-weight:600;color:var(--text-muted);font-size:.8rem;vertical-align:top">${hourStr}</td>
              ${days.map(d => {
                const dateStr = localDateStr(d);
                const hourAppts = weekAppts.filter(a => toLocalDateKey(a.date) === dateStr && parseInt(a.time, 10) === h);
                return `<td class="week-slot-cell" data-date="${dateStr}" data-time="${hourStr}" style="position:relative;min-height:52px;padding:4px;cursor:pointer;vertical-align:top">
                  ${hourAppts.map(a => {
                    const dentistObj = dentistsData.find(dt => dt.name === a.dentist);
                    const photoHtml = (dentistObj && dentistObj.photo)
                      ? `<img src="${dentistObj.photo}" style="width:16px;height:16px;border-radius:50%;object-fit:cover;vertical-align:middle;margin-right:4px;">`
                      : '';
                    return `<div class="cal-event ${a.status}" data-id="${a.id}" style="margin-bottom:3px;display:flex;align-items:center;" title="${a.time} - ${escapeHTML(a.patientName)}: ${escapeHTML(a.procedure)}">
                      ${photoHtml}<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${a.time} ${escapeHTML(a.patientName).split(' ')[0]}</span>
                    </div>`;
                  }).join('')}
                </td>`;
              }).join('')}
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;

  calView.querySelectorAll('.cal-event').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const appt = appointments.find(a => a.id === el.dataset.id);
      if (appt) openApptDetail(appt, parentContainer);
    });
  });

  calView.querySelectorAll('.week-slot-cell').forEach(cell => {
    cell.addEventListener('click', () => {
      openApptForm({ date: cell.dataset.date, time: cell.dataset.time }, parentContainer);
    });
  });
}

function openApptDetail(appt, parentContainer) {
  const statusLabels = { confirmed: 'Confirmado', pending: 'Pendente', completed: 'Concluído', cancelled: 'Cancelado' };
  const patient = getPatients().find(p => p.id === appt.patientId);
  const clinicName = getClinicInfo().clinicName || 'HS Corp';
  const cleanPhone = patient && patient.phone ? patient.phone.replace(/\D/g, '') : '';
  const reminderMsg = encodeURIComponent(
    `Olá ${appt.patientName.split(' ')[0]}! Aqui é da ${clinicName}. Passando para confirmar sua consulta de ${appt.procedure} no dia ${formatDate(appt.date)} às ${appt.time}${appt.dentist ? ` com ${appt.dentist}` : ''}. Podemos confirmar sua presença?`
  );
  const waLink = cleanPhone ? `https://wa.me/55${cleanPhone}?text=${reminderMsg}` : '';

  const modal = openModal({
    title: 'Detalhes da Consulta',
    content: `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
        <div><label style="font-size:.75rem;color:var(--text-muted)">Paciente</label><p style="font-weight:600">${escapeHTML(appt.patientName)}</p></div>
        <div><label style="font-size:.75rem;color:var(--text-muted)">Procedimento</label><p style="font-weight:600">${escapeHTML(appt.procedure)}</p></div>
        <div><label style="font-size:.75rem;color:var(--text-muted)">Data</label><p>${formatDate(appt.date)}</p></div>
        <div><label style="font-size:.75rem;color:var(--text-muted)">Horário</label><p>${escapeHTML(appt.time)} (${appt.duration || 60}min)</p></div>
        <div><label style="font-size:.75rem;color:var(--text-muted)">Dentista</label><p>${escapeHTML(appt.dentist || '-')}</p></div>
        <div><label style="font-size:.75rem;color:var(--text-muted)">Valor</label><p>R$ ${Number(appt.value || 0).toFixed(2).replace('.', ',')}</p></div>
        <div><label style="font-size:.75rem;color:var(--text-muted)">Status</label><p><span class="status-badge status-${appt.status}">${statusLabels[appt.status] || appt.status}</span></p></div>
        ${appt.notes ? `<div style="grid-column:span 2"><label style="font-size:.75rem;color:var(--text-muted)">Observações</label><p style="font-size:.86rem">${escapeHTML(appt.notes)}</p></div>` : ''}
        ${appt.cancelReason ? `<div style="grid-column:span 2;padding:10px;background:rgba(231,76,60,.07);border-radius:8px"><label style="font-size:.72rem;color:var(--accent-danger);font-weight:700">Motivo do Cancelamento</label><p style="font-size:.86rem;margin-top:2px">${escapeHTML(appt.cancelReason)}</p></div>` : ''}
      </div>`,
    footer: `
      <div style="display:flex;gap:6px;flex-wrap:wrap;width:100%;align-items:center">
        <button class="btn btn-danger btn-sm" id="delAppt" title="Excluir permanentemente">${icon('trash',14)}</button>
        ${appt.status !== 'completed' && appt.status !== 'cancelled' ? `<button class="btn btn-secondary btn-sm" id="cancelAppt" style="color:var(--accent-danger);border-color:rgba(231,76,60,.35)">${icon('xCircle',14)} Cancelar</button>` : ''}
        ${appt.status !== 'completed' ? `<button class="btn btn-secondary btn-sm" id="editAppt">${icon('edit',14)} Remarcar</button>` : ''}
        <div style="flex:1"></div>
        ${waLink ? `<a href="${waLink}" target="_blank" class="btn btn-sm" style="background:#25D366;color:#fff;text-decoration:none" title="Enviar lembrete pronto no WhatsApp">${icon('messageCircle',14)} Lembrete</a>` : ''}
        ${appt.status === 'pending' ? `<button class="btn btn-primary btn-sm" id="confirmAppt">${icon('check',14)} Confirmar</button>` : ''}
        ${appt.status !== 'completed' && appt.status !== 'cancelled' ? `<button class="btn btn-primary btn-sm" id="completeAppt" style="background:var(--accent);border-color:var(--accent)">${icon('checkCircle',14)} Concluir</button>` : ''}
        <button class="btn btn-secondary btn-sm" id="goPatRecordBtn">${icon('eye',14)} Prontuário</button>
      </div>
    `
  });

  modal.querySelector('#goPatRecordBtn').onclick = () => {
    closeAllModals();
    window.location.hash = `#/prontuario/${appt.patientId}`;
  };

  modal.querySelector('#delAppt')?.addEventListener('click', () => {
    if (confirm('Excluir permanentemente esta consulta? (Para manter histórico nos relatórios, prefira "Cancelar".)')) {
      deleteAppointment(appt.id);
      closeAllModals();
      toast.success('Consulta excluída');
      renderScheduling(parentContainer);
    }
  });

  modal.querySelector('#cancelAppt')?.addEventListener('click', () => {
    const reason = prompt(`Cancelar a consulta de ${appt.patientName}?\nInforme o motivo (opcional):`, 'Paciente solicitou cancelamento');
    if (reason === null) return;
    saveAppointment({ ...appt, status: 'cancelled', cancelReason: reason.trim() || 'Cancelada pela clínica' });
    closeAllModals();
    toast.info('Consulta marcada como Cancelada.');
    renderScheduling(parentContainer);
  });

  modal.querySelector('#editAppt')?.addEventListener('click', () => {
    closeAllModals();
    openApptForm({ existing: appt }, parentContainer);
  });

  modal.querySelector('#confirmAppt')?.addEventListener('click', () => {
    saveAppointment({ ...appt, status: 'confirmed' });
    closeAllModals();
    toast.success('Consulta confirmada!');
    renderScheduling(parentContainer);
  });

  modal.querySelector('#completeAppt')?.addEventListener('click', () => {
    const methods = ['PIX', 'Cartão Crédito', 'Cartão Débito', 'Dinheiro', 'Boleto', 'Convênio'];
    let isCompleting = false;
    const payModal = openModal({
      title: 'Concluir Consulta',
      content: `
        <p style="margin-bottom:14px;color:var(--text-secondary);font-size:.9rem;">
          Concluir a consulta de <strong style="color:var(--text)">${escapeHTML(appt.patientName)}</strong>
          (${escapeHTML(appt.procedure)} — <strong>R$ ${Number(appt.value || 0).toFixed(2).replace('.', ',')}</strong>)?
        </p>
        ${Number(appt.value || 0) > 0 ? `
        <div class="form-group">
          <label>Forma de Pagamento (Financeiro)</label>
          <select id="completeApptMethod">
            ${methods.map(m => `<option value="${m}">${m}</option>`).join('')}
          </select>
        </div>` : ''}
      `,
      footer: `
        <button class="btn btn-secondary" id="cancelCompleteApptBtn">Cancelar</button>
        <button class="btn btn-primary" id="confirmCompleteApptBtn">${icon('check', 16)} Confirmar Conclusão</button>
      `
    });
    payModal.querySelector('#cancelCompleteApptBtn').onclick = () => payModal.remove();
    payModal.querySelector('#confirmCompleteApptBtn').onclick = () => {
      if (isCompleting) return;
      isCompleting = true;
      const method = payModal.querySelector('#completeApptMethod')?.value || 'PIX';
      if (completeAppointmentProcess(appt.id, method)) {
        closeAllModals();
        toast.success('Consulta concluída e financeiro atualizado!');
        renderScheduling(parentContainer);
      } else {
        closeAllModals();
        renderScheduling(parentContainer);
      }
    };
  });
}

export function openApptForm(defaults = {}, parentContainer = null, onSaved = null) {
  const existing = defaults.existing || null;
  const isEdit = !!existing;
  const patients = getPatients().filter(p => p.status === 'active' || p.id === (existing?.patientId || defaults.patientId));
  const catalog = getProceduresCatalog();
  const today = localDateStr();
  const dentists = getData().settings?.dentists || [];

  const initPatientId = existing?.patientId || defaults.patientId || '';
  const initPat = patients.find(p => p.id === initPatientId);
  const initProc = existing?.procedure || defaults.procedure || '';
  const initDentist = existing?.dentist || defaults.dentist || (dentists[0]?.name || '');
  const initDate = existing ? toLocalDateKey(existing.date) : (defaults.date || today);
  const initTime = existing?.time || defaults.time || '09:00';
  const initDur = existing?.duration || 60;
  const initVal = existing ? (existing.value ?? '') : (defaults.value ?? '');
  const initNotes = existing?.notes || defaults.notes || '';
  const initStatus = existing?.status || 'pending';

  const modal = openModal({
    title: isEdit ? 'Editar / Remarcar Consulta' : 'Nova Consulta',
    size: 'lg',
    content: `
      <div id="conflictAlertBox" style="display:none;padding:10px 14px;border-radius:10px;background:rgba(245,166,35,.12);border:1px solid rgba(245,166,35,.4);color:#B45309;font-size:.84rem;margin-bottom:14px"></div>
      <div class="form-row">
        <div class="form-group"><label>Paciente *</label>
          <div class="autocomplete-wrapper" id="apptPatAuto">
            <input type="text" id="apptPatientSearch" placeholder="Digite o nome do paciente..." value="${escapeHTML(initPat?.name || existing?.patientName || '')}" autocomplete="off"/>
            <input type="hidden" id="apptPatient" value="${initPatientId}"/>
            <div class="autocomplete-dropdown" id="apptPatDropdown"></div>
          </div>
        </div>
        <div class="form-group"><label>Procedimento *</label>
          <select id="apptProc"><option value="">Selecione...</option>
            ${catalog.map(p => `<option value="${escapeHTML(p.name)}" data-price="${p.defaultPrice || 0}" ${initProc === p.name ? 'selected' : ''}>${escapeHTML(p.name)}${p.defaultPrice > 0 ? ` (R$ ${Number(p.defaultPrice).toFixed(0)})` : ''}</option>`).join('')}
            ${initProc && !catalog.some(p => p.name === initProc) ? `<option value="${escapeHTML(initProc)}" selected>${escapeHTML(initProc)}</option>` : ''}
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Data *</label><input type="date" id="apptDate" value="${initDate}"/></div>
        <div class="form-group"><label>Horário *</label><input type="time" id="apptTime" value="${initTime}"/></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Duração (min)</label>
          <select id="apptDur">
            ${[30, 45, 60, 90, 120].map(dur => `<option value="${dur}" ${Number(initDur) === dur ? 'selected' : ''}>${dur}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Dentista *</label>
          <select id="apptDentist">
            ${dentists.length === 0 ? '<option value="">Sem dentistas cadastrados</option>' : ''}
            ${dentists.map(d => `<option value="${escapeHTML(d.name)}" ${initDentist === d.name ? 'selected' : ''}>${escapeHTML(d.name)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Valor (R$)</label><input type="number" id="apptValue" step="0.01" min="0" placeholder="0.00" value="${initVal}"/></div>
        ${isEdit ? `
        <div class="form-group"><label>Status</label>
          <select id="apptStatus">
            <option value="pending" ${initStatus==='pending'?'selected':''}>Pendente</option>
            <option value="confirmed" ${initStatus==='confirmed'?'selected':''}>Confirmado</option>
            <option value="cancelled" ${initStatus==='cancelled'?'selected':''}>Cancelado</option>
          </select>
        </div>` : `<div></div>`}
      </div>
      <div class="form-group"><label>Observações</label><textarea id="apptNotes" rows="2">${escapeHTML(initNotes)}</textarea></div>
    `,
    footer: `<button class="btn btn-secondary" id="cancelApptFormBtn">Cancelar</button>
      <button class="btn btn-primary" id="saveApptBtn">${isEdit ? 'Salvar Remarcação' : 'Agendar'}</button>`
  });

  modal.querySelector('#cancelApptFormBtn').onclick = () => modal.remove();

  // Autocomplete de Paciente (instantâneo mesmo com milhares de pacientes)
  const searchIn = modal.querySelector('#apptPatientSearch');
  const hiddenIn = modal.querySelector('#apptPatient');
  const dropEl = modal.querySelector('#apptPatDropdown');
  let selectedPatId = initPatientId;

  const renderPatDrop = (q) => {
    const query = q.toLowerCase().trim();
    const matches = query ? patients.filter(p => p.name && p.name.toLowerCase().includes(query)) : patients;
    if (matches.length === 0) {
      dropEl.innerHTML = '<div class="autocomplete-item autocomplete-empty">Nenhum paciente ativo encontrado</div>';
      dropEl.classList.add('open');
      return;
    }
    dropEl.innerHTML = matches.slice(0, 30).map(p => `
      <div class="autocomplete-item" data-id="${p.id}" data-name="${escapeHTML(p.name)}">
        <span class="autocomplete-item-name">${escapeHTML(p.name)}</span>
        ${p.phone ? `<span class="autocomplete-item-detail">${escapeHTML(formatPhone(p.phone))}</span>` : ''}
      </div>
    `).join('');
    dropEl.classList.add('open');
    dropEl.querySelectorAll('.autocomplete-item[data-id]').forEach(item => {
      item.onclick = () => {
        selectedPatId = item.dataset.id;
        hiddenIn.value = item.dataset.id;
        searchIn.value = item.dataset.name;
        dropEl.classList.remove('open');
      };
    });
  };

  searchIn.addEventListener('input', () => {
    selectedPatId = '';
    hiddenIn.value = '';
    renderPatDrop(searchIn.value);
  });
  searchIn.addEventListener('focus', () => renderPatDrop(searchIn.value));
  document.addEventListener('click', function _closeApptDrop(e) {
    if (!document.body.contains(modal)) { document.removeEventListener('click', _closeApptDrop); return; }
    if (!e.target.closest('#apptPatAuto') && !e.target.closest('#saveApptBtn')) {
      dropEl.classList.remove('open');
    }
  });

  // Preenche valor padrão do catálogo ao escolher procedimento
  modal.querySelector('#apptProc').addEventListener('change', (e) => {
    const opt = e.target.selectedOptions[0];
    const price = Number(opt?.dataset?.price || 0);
    const valInput = modal.querySelector('#apptValue');
    if (price > 0 && (!isEdit || !valInput.value)) {
      valInput.value = price.toFixed(2);
    }
  });

  // Checagem ao vivo de conflito de horário do dentista
  const checkConflictLive = () => {
    const conflict = findDentistConflict({
      date: modal.querySelector('#apptDate').value,
      time: modal.querySelector('#apptTime').value,
      duration: modal.querySelector('#apptDur').value,
      dentist: modal.querySelector('#apptDentist').value,
      ignoreId: existing?.id || null
    });
    const box = modal.querySelector('#conflictAlertBox');
    if (conflict) {
      box.style.display = 'block';
      box.innerHTML = `⚠️ <strong>Conflito de horário detectado:</strong> ${escapeHTML(conflict.dentist)} já possui atendimento agendado com <strong>${escapeHTML(conflict.patientName)}</strong> (${escapeHTML(conflict.procedure)}) às <strong>${escapeHTML(conflict.time)}</strong> (${conflict.duration || 60}min).`;
    } else {
      box.style.display = 'none';
    }
    return conflict;
  };
  ['#apptDate', '#apptTime', '#apptDur', '#apptDentist'].forEach(sel => {
    modal.querySelector(sel)?.addEventListener('change', checkConflictLive);
  });
  checkConflictLive();

  let isSavingAppt = false;
  modal.querySelector('#saveApptBtn').onclick = () => {
    if (isSavingAppt) return;
    let patientId = hiddenIn.value;
    if (!patientId && searchIn.value.trim()) {
      const exact = patients.find(p => p.name && p.name.toLowerCase().trim() === searchIn.value.toLowerCase().trim());
      if (exact) patientId = exact.id;
    }
    const proc = modal.querySelector('#apptProc').value;
    const date = modal.querySelector('#apptDate').value;
    const time = modal.querySelector('#apptTime').value;
    const dentist = modal.querySelector('#apptDentist').value;

    if (!patientId || !proc || !date || !time) {
      toast.error('Preencha paciente, procedimento, data e horário');
      return;
    }
    const patient = patients.find(p => p.id === patientId);
    if (!patient) { toast.error('Selecione um paciente válido da lista'); return; }

    const conflict = checkConflictLive();
    if (conflict && !confirm(`Conflito de horário: ${dentist} já tem ${conflict.patientName} às ${conflict.time}.\n\nDeseja agendar mesmo assim (encaixe)?`)) {
      return;
    }

    isSavingAppt = true;
    saveAppointment({
      ...(existing || {}),
      patientId,
      patientName: patient.name,
      date,
      time,
      duration: +modal.querySelector('#apptDur').value,
      procedure: proc,
      dentist,
      status: isEdit ? (modal.querySelector('#apptStatus')?.value || initStatus) : 'pending',
      value: Math.max(0, Number(modal.querySelector('#apptValue').value) || 0),
      notes: modal.querySelector('#apptNotes').value.trim()
    });

    if (defaults.waitlistId) {
      deleteWaitingListItem(defaults.waitlistId);
    }

    closeAllModals();
    toast.success(isEdit ? 'Consulta remarcada com sucesso!' : 'Consulta agendada com sucesso!');
    if (typeof onSaved === 'function') onSaved();
    else if (parentContainer) renderScheduling(parentContainer);
  };
}

// ─── Modal Lista de Espera (Encaixes) ────────────────────
function openWaitingListModal(parentContainer) {
  const patients = getPatients().filter(p => p.status === 'active');
  const dentists = getData().settings?.dentists || [];
  const catalog = getProceduresCatalog();
  const clinicName = getClinicInfo().clinicName || 'HS Corp';

  function renderContent(modal) {
    const items = getWaitingList().filter(w => w.status === 'waiting')
      .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
    const body = modal.querySelector('.modal-body');

    body.innerHTML = `
      <div style="background:var(--bg-subtle);padding:14px;border-radius:10px;border:1px solid var(--border);margin-bottom:16px">
        <h5 style="font-size:.86rem;font-weight:700;margin:0 0 10px 0">Adicionar Paciente à Lista de Espera</h5>
        <div class="form-row">
          <div class="form-group" style="margin-bottom:8px"><label>Paciente *</label>
            <select id="wlPatient">
              <option value="">Selecione...</option>
              ${patients.map(p => `<option value="${p.id}">${escapeHTML(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin-bottom:8px"><label>Procedimento *</label>
            <select id="wlProc">
              <option value="">Selecione...</option>
              ${catalog.map(c => `<option value="${escapeHTML(c.name)}">${escapeHTML(c.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group" style="margin-bottom:8px"><label>Dentista Preferido</label>
            <select id="wlDentist">
              <option value="">Qualquer dentista</option>
              ${dentists.map(d => `<option value="${escapeHTML(d.name)}">${escapeHTML(d.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin-bottom:8px"><label>Turno Preferido</label>
            <select id="wlShift">
              <option value="Qualquer horário">Qualquer horário</option>
              <option value="Manhã">Manhã</option>
              <option value="Tarde">Tarde</option>
              <option value="Fim de dia">Fim de dia</option>
            </select>
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <input type="text" id="wlNotes" placeholder="Observação (ex: urgente, dor no dente 36)..." style="flex:1;padding:7px 10px;border-radius:8px;border:1px solid var(--border);font-size:.84rem"/>
          <button type="button" class="btn btn-primary btn-sm" id="addWaitlistBtn">${icon('plus', 14)} Adicionar</button>
        </div>
      </div>

      ${items.length === 0 ? `
        <div style="text-align:center;padding:30px 16px;color:var(--text-muted)">
          <p style="font-size:.88rem">Nenhum paciente aguardando encaixe no momento.</p>
        </div>
      ` : `
        <div style="display:flex;flex-direction:column;gap:8px;max-height:320px;overflow-y:auto">
          ${items.map((w, idx) => {
            const pat = patients.find(p => p.id === w.patientId);
            const phone = (pat?.phone || w.phone || '').replace(/\D/g, '');
            const msg = encodeURIComponent(`Olá ${w.patientName.split(' ')[0]}! Aqui é da ${clinicName}. Surgiu uma vaga para encaixe de ${w.procedure}${w.dentist ? ` com ${w.dentist}` : ''}. Você teria disponibilidade?`);
            return `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg)">
                <div>
                  <div style="font-weight:600;font-size:.9rem">#${idx + 1} · ${escapeHTML(w.patientName)} <span style="font-size:.74rem;font-weight:500;color:var(--primary);background:var(--primary-bg);padding:2px 7px;border-radius:8px;margin-left:4px">${escapeHTML(w.preferredShift || 'Qualquer')}</span></div>
                  <div style="font-size:.78rem;color:var(--text-secondary)">${escapeHTML(w.procedure)} · ${escapeHTML(w.dentist || 'Qualquer dentista')} ${w.notes ? `· "${escapeHTML(w.notes)}"` : ''}</div>
                </div>
                <div style="display:flex;gap:6px;flex-shrink:0">
                  ${phone ? `<a href="https://wa.me/55${phone}?text=${msg}" target="_blank" class="btn btn-sm" style="background:#25D366;color:#fff;text-decoration:none;padding:5px 8px" title="Avisar vaga no WhatsApp">${icon('messageCircle', 13)}</a>` : ''}
                  <button type="button" class="btn btn-primary btn-sm wl-schedule-btn" data-id="${w.id}">${icon('calendar', 13)} Encaixar</button>
                  <button type="button" class="btn btn-danger btn-sm wl-del-btn" data-id="${w.id}" title="Remover">${icon('trash', 13)}</button>
                </div>
              </div>`;
          }).join('')}
        </div>
      `}
    `;

    body.querySelector('#addWaitlistBtn').onclick = () => {
      const pid = body.querySelector('#wlPatient').value;
      const proc = body.querySelector('#wlProc').value;
      if (!pid || !proc) { toast.error('Selecione o paciente e o procedimento'); return; }
      const pat = patients.find(p => p.id === pid);
      saveWaitingListItem({
        patientId: pid,
        patientName: pat?.name || 'Paciente',
        phone: pat?.phone || '',
        procedure: proc,
        dentist: body.querySelector('#wlDentist').value,
        preferredShift: body.querySelector('#wlShift').value,
        notes: body.querySelector('#wlNotes').value.trim()
      });
      toast.success('Adicionado à Lista de Espera!');
      renderContent(modal);
      renderScheduling(parentContainer);
    };

    body.querySelectorAll('.wl-schedule-btn').forEach(btn => {
      btn.onclick = () => {
        const w = getWaitingList().find(x => x.id === btn.dataset.id);
        if (!w) return;
        closeAllModals();
        openApptForm({
          patientId: w.patientId,
          procedure: w.procedure,
          dentist: w.dentist,
          notes: w.notes,
          waitlistId: w.id
        }, parentContainer);
      };
    });

    body.querySelectorAll('.wl-del-btn').forEach(btn => {
      btn.onclick = () => {
        deleteWaitingListItem(btn.dataset.id);
        toast.info('Removido da Lista de Espera.');
        renderContent(modal);
        renderScheduling(parentContainer);
      };
    });
  }

  const modal = openModal({
    title: 'Lista de Espera & Encaixes',
    size: 'lg',
    content: '<div></div>',
    footer: `<button class="btn btn-secondary" id="closeWlModalBtn">Fechar</button>`
  });
  modal.querySelector('#closeWlModalBtn').onclick = () => modal.remove();
  renderContent(modal);
}

function openDayAppointmentsModal(dateStr, dayAppts, parentContainer) {
  const formattedDate = formatDate(dateStr);
  const dentistsData = getData().settings?.dentists || [];

  const modal = openModal({
    title: `Agendamentos - ${formattedDate}`,
    size: 'lg',
    content: `
      <div style="display:flex;flex-direction:column;gap:8px;max-height:450px;overflow-y:auto;padding-right:8px;">
        ${dayAppts.length === 0 ? '<p style="color:var(--text-muted);text-align:center;padding:20px 0;">Nenhum agendamento neste dia.</p>' : ''}
        ${dayAppts.map(a => {
          const dentistObj = dentistsData.find(dt => dt.name === a.dentist);
          const photoHtml = (dentistObj && dentistObj.photo)
            ? `<img src="${dentistObj.photo}" style="width:24px;height:24px;border-radius:50%;object-fit:cover;vertical-align:middle;margin-right:8px;">`
            : `<div style="width:24px;height:24px;border-radius:50%;background:var(--border);color:var(--text-muted);display:flex;align-items:center;justify-content:center;margin-right:8px;font-size:10px;font-weight:bold;flex-shrink:0;">${a.dentist ? escapeHTML(a.dentist.charAt(0)) : '?'}</div>`;
          return `
            <div class="card day-appt-card" data-id="${a.id}" style="padding:12px;cursor:pointer;border:1px solid var(--border);border-left:4px solid ${a.status === 'confirmed' ? 'var(--accent)' : a.status === 'completed' ? 'var(--accent-success)' : a.status === 'cancelled' ? 'var(--accent-danger)' : 'var(--accent-warn)'};">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div>
                  <h4 style="font-weight:600;margin-bottom:6px;font-size:1.05rem;">${escapeHTML(a.time)} - ${escapeHTML(a.patientName)}</h4>
                  <div style="display:flex;align-items:center;font-size:.85rem;color:var(--text-muted);">
                    ${photoHtml} ${escapeHTML(a.procedure)} · <span style="margin-left:4px;font-weight:500;">${escapeHTML(a.dentist)}</span>
                  </div>
                </div>
                ${isNoShow(a, new Date()) ? `<span class="status-badge status-cancelled">Faltou</span>` : `<span class="status-badge status-${a.status}">${a.status === 'confirmed' ? 'Confirmado' : a.status === 'completed' ? 'Concluído' : a.status === 'cancelled' ? 'Cancelado' : 'Pendente'}</span>`}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" id="closeDayApptsBtn">Fechar</button>
      <button class="btn btn-primary" id="addApptFromDayBtn">${icon('plus',14)} Novo neste dia</button>
    `
  });

  modal.querySelector('#closeDayApptsBtn').onclick = () => modal.remove();

  modal.querySelectorAll('.day-appt-card').forEach(card => {
    card.addEventListener('click', () => {
      const appt = dayAppts.find(a => a.id === card.dataset.id);
      if (appt) {
        modal.remove();
        openApptDetail(appt, parentContainer);
      }
    });
  });

  modal.querySelector('#addApptFromDayBtn').addEventListener('click', () => {
    modal.remove();
    openApptForm({ date: dateStr }, parentContainer);
  });
}

function openDateSelectionModal(parentContainer) {
  const today = new Date();
  const modal = openModal({
    title: 'Escolha a Data da Consulta',
    content: `
      <div style="display:flex; flex-direction:column; gap: 20px; align-items:center; padding: 20px 0;">
        <div style="background: linear-gradient(135deg, var(--primary), var(--accent)); color: white; border-radius: 50%; width: 64px; height: 64px; display:flex; align-items:center; justify-content:center; box-shadow: 0 4px 15px rgba(99, 102, 241, 0.4);">
          ${icon('calendar', 32)}
        </div>
        <h3 style="font-weight: 600; text-align: center; margin: 0; font-size: 1.25rem;">Para qual dia deseja agendar?</h3>
        <div style="width: 100%; max-width: 320px; margin-top: 10px;">
          <input type="date" id="selectedDateInput" value="${localDateStr(today)}" 
            style="width: 100%; padding: 16px; border-radius: 12px; border: 2px solid var(--primary); font-size: 1.2rem; font-weight: 600; text-align: center; color: var(--text-main); outline: none; box-shadow: 0 2px 10px rgba(0,0,0,0.05); cursor: pointer;"
          />
        </div>
        <div style="display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; width: 100%; margin-top: 10px;">
          <button class="btn btn-secondary btn-sm date-quick-btn" data-days="0" style="padding: 8px 16px;">Hoje</button>
          <button class="btn btn-secondary btn-sm date-quick-btn" data-days="1" style="padding: 8px 16px;">Amanhã</button>
          <button class="btn btn-secondary btn-sm date-quick-btn" data-days="7" style="padding: 8px 16px;">Próxima Semana</button>
        </div>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" id="cancelDateSelBtn">Cancelar</button>
      <button class="btn btn-primary" id="continueToApptBtn" style="min-width: 150px; justify-content: center;">Continuar ${icon('chevronRight', 16)}</button>
    `
  });

  modal.querySelector('#cancelDateSelBtn').onclick = () => modal.remove();
  const dateInput = modal.querySelector('#selectedDateInput');

  modal.querySelectorAll('.date-quick-btn').forEach(btn => {
    btn.onclick = () => {
      const targetDate = new Date();
      targetDate.setDate(targetDate.getDate() + parseInt(btn.dataset.days, 10));
      dateInput.value = localDateStr(targetDate);
    };
  });

  modal.querySelector('#continueToApptBtn').onclick = () => {
    const selectedDate = dateInput.value;
    if (!selectedDate) { toast.error('Por favor, escolha uma data válida.'); return; }
    modal.remove();
    openApptForm({ date: selectedDate }, parentContainer);
  };
}

// ─── Modal de Faltas (No-Shows) ──────────────────────────────
function openFaltasModal() {
  const allAppts = getAppointments();
  const now = new Date();
  const todayStr = localDateStr(now);

  function getNoShows(startDate, endDate) {
    return allAppts.filter(a => {
      const k = toLocalDateKey(a.date);
      if (!k || k < startDate || k > endDate) return false;
      return isNoShow(a, now);
    }).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || ''));
  }

  function toStr(d) { return localDateStr(d); }
  const startOfWeek = new Date(now); startOfWeek.setDate(now.getDate() - now.getDay());
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const periods = {
    day:   { label: 'Hoje',   start: todayStr,           end: todayStr },
    week:  { label: 'Semana', start: toStr(startOfWeek),  end: todayStr },
    month: { label: 'Mês',    start: toStr(startOfMonth), end: todayStr },
  };

  let activePeriod = 'month';
  let customStart = toStr(startOfMonth);
  let customEnd = todayStr;

  function getCurrentNoShows() {
    if (activePeriod === 'custom') return getNoShows(customStart, customEnd);
    const p = periods[activePeriod];
    return getNoShows(p.start, p.end);
  }

  function getPeriodLabel() {
    if (activePeriod === 'custom') return `${formatDate(customStart)} — ${formatDate(customEnd)}`;
    return periods[activePeriod].label;
  }

  function renderModalContent(modal) {
    const noShows = getCurrentNoShows();
    const periodLabel = getPeriodLabel();
    const uniquePatients = new Set(noShows.map(a => a.patientId)).size;

    const body = modal.querySelector('.modal-body');
    body.innerHTML = `
      <div class="faltas-tabs">
        ${['day','week','month','custom'].map(key => `
          <button class="faltas-tab-btn ${activePeriod === key ? 'active' : ''}" data-period="${key}">
            ${key === 'day' ? icon('calendar', 14) + ' Hoje' : ''}
            ${key === 'week' ? icon('calendar', 14) + ' Semana' : ''}
            ${key === 'month' ? icon('calendar', 14) + ' Mês' : ''}
            ${key === 'custom' ? icon('filter', 14) + ' Período' : ''}
          </button>
        `).join('')}
      </div>

      <div class="faltas-custom-range" style="display:${activePeriod === 'custom' ? 'flex' : 'none'}">
        <div class="faltas-custom-field"><label>De</label><input type="date" id="faltasStartDate" value="${customStart}" /></div>
        <div class="faltas-custom-field"><label>Até</label><input type="date" id="faltasEndDate" value="${customEnd}" max="${todayStr}" /></div>
        <button class="btn btn-primary btn-sm" id="faltasApplyRange" style="align-self:flex-end;">${icon('search', 14)} Filtrar</button>
      </div>

      <div class="faltas-summary">
        <div class="faltas-summary-icon">${icon('alertCircle', 22)}</div>
        <div class="faltas-summary-info">
          <div class="faltas-summary-count">${noShows.length} falta${noShows.length !== 1 ? 's' : ''}</div>
          <div class="faltas-summary-detail">${uniquePatients} paciente${uniquePatients !== 1 ? 's' : ''} · ${periodLabel}</div>
        </div>
      </div>

      ${noShows.length === 0 ? `
        <div class="faltas-empty">
          ${icon('check', 48)}
          <h4>Nenhuma falta registrada</h4>
          <p>Todos os pacientes compareceram neste período.</p>
        </div>
      ` : `
        <div class="faltas-patient-list">
          ${noShows.map(a => {
            const initials = escapeHTML(a.patientName).split(' ').filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
            return `
              <div class="faltas-patient-item">
                <div class="faltas-patient-avatar">${initials}</div>
                <div class="faltas-patient-info">
                  <a href="#/prontuario/${a.patientId}" class="faltas-patient-name">${escapeHTML(a.patientName)}</a>
                  <div class="faltas-patient-meta">
                    <span>${icon('calendar', 12)} ${formatDate(a.date)}</span>
                    <span>${icon('clock', 12)} ${escapeHTML(a.time)}</span>
                    <span>${icon('fileText', 12)} ${escapeHTML(a.procedure)}</span>
                    <span>${icon('user', 12)} ${escapeHTML(a.dentist)}</span>
                  </div>
                </div>
                <div class="faltas-patient-status"><span class="status-badge status-cancelled" style="font-size:.7rem;">Faltou</span></div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    `;

    body.querySelectorAll('.faltas-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => { activePeriod = btn.dataset.period; renderModalContent(modal); });
    });

    body.querySelector('#faltasApplyRange')?.addEventListener('click', () => {
      customStart = body.querySelector('#faltasStartDate').value;
      customEnd = body.querySelector('#faltasEndDate').value;
      if (customStart > customEnd) { toast.error('A data inicial deve ser anterior à data final.'); return; }
      renderModalContent(modal);
    });

    body.querySelectorAll('.faltas-patient-name').forEach(link => {
      link.addEventListener('click', () => closeAllModals());
    });
  }

  const modal = openModal({
    title: 'Faltas — Pacientes Ausentes',
    size: 'lg',
    content: '<div></div>',
    footer: `<button class="btn btn-secondary" id="closeFaltasBtn">Fechar</button>`
  });
  modal.querySelector('#closeFaltasBtn').onclick = () => modal.remove();
  renderModalContent(modal);
}
