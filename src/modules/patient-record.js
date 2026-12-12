import { icon } from '../utils/icons.js';
import { formatCurrency, formatDate, formatDateTime, formatPhone, formatCPF, getInitials, getAge, escapeHTML, isNoShow, localDateTimeStr, toLocalDateKey, compressImage } from '../utils/helpers.js';
import { getPatient, getClinicalRecords, saveClinicalRecord, getPhotos, savePhoto, getTreatments, saveTreatment, getAppointments, getTransactions, getDocuments, saveDocument, deleteDocument, getData } from '../modules/store.js';
import { openModal, closeAllModals } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { openPatientForm } from './patients.js';
import { renderOdontogramModule } from '../components/odontogram.js';

let currentTab = 'dados';
const MAX_PDF_BYTES = 2 * 1024 * 1024; // 2 MB para proteger a cota do localStorage

export function renderPatientRecord(container, patientId) {
  const p = getPatient(patientId);
  if (!p) { container.innerHTML = '<div class="empty-state"><h3>Paciente não encontrado</h3></div>'; return; }

  const photos = getPhotos(patientId);
  const documents = getDocuments(patientId);

  container.innerHTML = `
    <div style="margin-bottom:20px">
      <button class="btn btn-secondary btn-sm" onclick="location.hash='#/pacientes'">${icon('arrowLeft',16)} Voltar</button>
    </div>
    <div class="card" style="margin-bottom:24px">
      <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap">
        <div class="patient-avatar" style="width:72px;height:72px;font-size:1.4rem">${getInitials(p.name)}</div>
        <div style="flex:1">
          <h2 style="font-size:1.4rem;font-weight:700;margin-bottom:2px">${escapeHTML(p.name)}</h2>
          <div style="display:flex;gap:16px;flex-wrap:wrap;color:var(--text-secondary);font-size:.82rem">
            ${p.birth ? `<span>${getAge(p.birth)} anos</span>` : ''}
            ${p.phone ? `<span>${formatPhone(p.phone)}</span>` : ''}
            ${p.email ? `<span>${escapeHTML(p.email)}</span>` : ''}
          </div>
          <div style="margin-top:8px;display:flex;gap:6px">
            <span class="status-badge status-${p.status}">${p.status === 'active' ? 'Ativo' : 'Inativo'}</span>
            ${(p.tags||[]).map(t => `<span style="background:var(--primary-bg);color:var(--primary);padding:3px 10px;border-radius:12px;font-size:.72rem;font-weight:600">${escapeHTML(t)}</span>`).join('')}
          </div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-secondary btn-sm" id="editPatientBtn">${icon('edit',14)} Editar</button>
          <button class="btn btn-primary btn-sm" onclick="location.hash='#/agenda'">${icon('calendar',14)} Agendar</button>
        </div>
      </div>
    </div>

    <div class="tabs" id="recordTabs">
      <button class="tab-btn ${currentTab==='dados'?'active':''}" data-tab="dados">Dados Pessoais</button>
      <button class="tab-btn ${currentTab==='historico'?'active':''}" data-tab="historico">Histórico Clínico</button>
      <button class="tab-btn ${currentTab==='odontograma'?'active':''}" data-tab="odontograma">Odontograma</button>
      <button class="tab-btn ${currentTab==='fotos'?'active':''}" data-tab="fotos" id="tabPhotosBtn">Fotos (${photos.length})</button>
      <button class="tab-btn ${currentTab==='documentos'?'active':''}" data-tab="documentos" id="tabDocsBtn">Documentos (${documents.length})</button>
      <button class="tab-btn ${currentTab==='tratamentos'?'active':''}" data-tab="tratamentos">Tratamentos</button>
      <button class="tab-btn ${currentTab==='financeiro'?'active':''}" data-tab="financeiro">Financeiro</button>
      <button class="tab-btn ${currentTab==='agendamentos'?'active':''}" data-tab="agendamentos">Agendamentos</button>
    </div>
    <div id="tabContent"></div>
  `;

  document.getElementById('editPatientBtn').onclick = () => { openPatientForm(getPatient(patientId) || p); };

  function updateTabCounts() {
    const phBtn = document.getElementById('tabPhotosBtn');
    const docBtn = document.getElementById('tabDocsBtn');
    if (phBtn) phBtn.textContent = `Fotos (${getPhotos(patientId).length})`;
    if (docBtn) docBtn.textContent = `Documentos (${getDocuments(patientId).length})`;
  }

  // Tab switching
  container.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      currentTab = btn.dataset.tab;
      container.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderTab();
    });
  });

  // SEMPRE lê dados frescos do store ao trocar de aba (evita dados recém-salvos sumirem ao alternar abas!)
  function renderTab() {
    const tc = document.getElementById('tabContent');
    if (!tc) return;
    const latestPatient = getPatient(patientId) || p;
    updateTabCounts();

    switch (currentTab) {
      case 'dados': renderDados(tc, latestPatient); break;
      case 'historico': renderHistorico(tc, patientId, getClinicalRecords(patientId)); break;
      case 'odontograma': renderOdontogramTab(tc, patientId); break;
      case 'fotos': renderFotos(tc, patientId, getPhotos(patientId), updateTabCounts); break;
      case 'documentos': renderDocumentos(tc, patientId, getDocuments(patientId), updateTabCounts); break;
      case 'tratamentos': renderTratamentos(tc, patientId, getTreatments(patientId)); break;
      case 'financeiro': {
        const transactions = getTransactions().filter(t => t.patientId === patientId);
        const totalPaid = transactions.filter(t => t.type === 'income' && t.status === 'paid').reduce((s, t) => s + (Number(t.amount)||0), 0);
        const totalPending = transactions.filter(t => t.type === 'income' && t.status === 'pending').reduce((s, t) => s + (Number(t.amount)||0), 0);
        renderFinanceiro(tc, transactions, totalPaid, totalPending);
        break;
      }
      case 'agendamentos': renderAgendamentos(tc, getAppointments().filter(a => a.patientId === patientId)); break;
    }
  }
  renderTab();
}

function renderDados(tc, p) {
  tc.innerHTML = `<div class="card"><div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Nome Completo</label><span style="font-weight:600">${escapeHTML(p.name)}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">CPF</label><span>${formatCPF(p.cpf)||'-'}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Telefone</label><span>${formatPhone(p.phone)||'-'}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Email</label><span>${escapeHTML(p.email||'-')}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Data de Nascimento</label><span>${formatDate(p.birth)||'-'} ${p.birth?'('+getAge(p.birth)+' anos)':''}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Gênero</label><span>${p.gender==='M'?'Masculino':p.gender==='F'?'Feminino':p.gender||'-'}</span></div>
    <div style="grid-column:span 2"><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Endereço</label><span>${escapeHTML(p.address||'-')}</span></div>
    <div style="grid-column:span 2"><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Observações</label><span>${escapeHTML(p.notes||'Nenhuma observação')}</span></div>
  </div></div>`;
}

function renderHistorico(tc, patientId, records) {
  const sorted = [...records].sort((a,b)=>new Date(b.date || b.createdAt || 0)-new Date(a.date || a.createdAt || 0));
  tc.innerHTML = `<div style="display:flex;justify-content:flex-end;margin-bottom:16px">
    <button class="btn btn-primary btn-sm" id="addRecordBtn">${icon('plus',14)} Novo Registro</button>
  </div>
  ${sorted.length === 0 ? '<div class="card"><div class="empty-state"><h3>Nenhum registro clínico</h3></div></div>' : `
  <div class="card"><div class="timeline">
    ${sorted.map(r => `
      <div class="timeline-item">
        <div class="t-date">${formatDateTime(r.date)}</div>
        <div class="t-title">${escapeHTML(r.procedure)} ${r.tooth?'(Dente '+escapeHTML(r.tooth)+')':''}</div>
        <div class="t-desc">${escapeHTML(r.dentist)} — ${escapeHTML(r.notes||'')}</div>
      </div>
    `).join('')}
  </div></div>`}`;

  document.getElementById('addRecordBtn')?.addEventListener('click', () => {
    let isSubmitting = false;
    const modal = openModal({
      title: 'Novo Registro Clínico', content: `
        <div class="form-row">
          <div class="form-group"><label>Procedimento</label><input type="text" id="recProc"/></div>
          <div class="form-group"><label>Dente (opcional)</label><input type="text" id="recTooth" placeholder="Ex: 36"/></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Dentista</label>
            <select id="recDentist">
              ${(getData().settings?.dentists || []).length === 0 ? '<option value="Recepção">Recepção</option>' : (getData().settings?.dentists || []).map(d => `<option value="${escapeHTML(d.name)}">${escapeHTML(d.name)}</option>`).join('')}
            </select></div>
          <div class="form-group"><label>Data</label><input type="datetime-local" id="recDate" value="${localDateTimeStr()}"/></div>
        </div>
        <div class="form-group"><label>Observações</label><textarea id="recNotes" rows="3"></textarea></div>
      `, footer: `<button class="btn btn-secondary" id="cancelRecBtn">Cancelar</button>
        <button class="btn btn-primary" id="saveRecBtn">Salvar</button>`
    });
    modal.querySelector('#cancelRecBtn').onclick = () => modal.remove();
    modal.querySelector('#saveRecBtn').onclick = () => {
      if (isSubmitting) return;
      const proc = modal.querySelector('#recProc').value.trim();
      if (!proc) { toast.error('Procedimento é obrigatório'); return; }
      isSubmitting = true;
      const dateInput = modal.querySelector('#recDate').value;
      saveClinicalRecord({ patientId, procedure: proc, tooth: modal.querySelector('#recTooth').value.trim(),
        dentist: modal.querySelector('#recDentist').value, date: dateInput ? new Date(dateInput).toISOString() : new Date().toISOString(),
        notes: modal.querySelector('#recNotes').value.trim() });
      closeAllModals(); toast.success('Registro salvo!');
      renderHistorico(tc, patientId, getClinicalRecords(patientId));
    };
  });
}

function renderOdontogramTab(tc, patientId) {
  renderOdontogramModule(tc, patientId);
}

function renderFotos(tc, patientId, photos, onUpdate) {
  tc.innerHTML = `
    <div style="display:flex;justify-content:flex-end;margin-bottom:16px">
      <button class="btn btn-primary btn-sm" id="addPhotoBtn">${icon('camera',14)} Adicionar Fotos</button>
      <input type="file" id="photoInput" accept="image/*" multiple style="display:none"/>
    </div>
    ${photos.length === 0 ? '<div class="card"><div class="empty-state"><h3>Nenhuma foto</h3><p>Adicione fotos clínicas do paciente</p></div></div>' : `
    <div class="photo-grid">
      ${photos.map(ph => `
        <div class="photo-card">
          <img src="${ph.data}" alt="${escapeHTML(ph.category||'Foto')}"/>
          <div class="photo-overlay">
            <span>${escapeHTML(ph.category||'Foto')} · ${formatDate(ph.createdAt)}</span>
          </div>
        </div>
      `).join('')}
    </div>`}`;

  document.getElementById('addPhotoBtn')?.addEventListener('click', () => document.getElementById('photoInput').click());
  document.getElementById('photoInput')?.addEventListener('change', (e) => {
    Array.from(e.target.files).forEach(async (file) => {
      try {
        const compressed = await compressImage(file, 1200, 0.78);
        savePhoto({ patientId, data: compressed, category: 'Clínica', name: file.name });
        toast.success('Foto adicionada!');
        if (onUpdate) onUpdate();
        renderFotos(tc, patientId, getPhotos(patientId), onUpdate);
      } catch {
        toast.error('Erro ao processar imagem');
      }
    });
  });
}

function renderTratamentos(tc, patientId, treatments) {
  tc.innerHTML = `
    <div style="display:flex;justify-content:flex-end;margin-bottom:16px">
      <button class="btn btn-primary btn-sm" id="addTreatBtn">${icon('plus',14)} Novo Tratamento</button>
    </div>
    ${treatments.length === 0 ? '<div class="card"><div class="empty-state"><h3>Nenhum tratamento</h3></div></div>' : `
    <div style="display:flex;flex-direction:column;gap:12px">
      ${treatments.map(t => `
        <div class="card" style="display:flex;align-items:center;gap:16px">
          <div style="flex:1">
            <div style="font-weight:600;margin-bottom:4px">${escapeHTML(t.procedure)}</div>
            <div style="font-size:.8rem;color:var(--text-secondary)">${escapeHTML(t.dentist)} · Início: ${formatDate(t.startDate)}</div>
            <div style="display:flex;align-items:center;gap:8px;margin-top:8px">
              <div style="flex:1;height:6px;background:var(--border);border-radius:3px;overflow:hidden">
                <div style="height:100%;width:${Math.min(100, (t.completedSessions/Math.max(1,t.totalSessions))*100)}%;background:var(--primary);border-radius:3px;transition:width .3s"></div>
              </div>
              <span style="font-size:.75rem;font-weight:600;color:var(--text-secondary)">${t.completedSessions}/${t.totalSessions}</span>
            </div>
          </div>
          <div style="text-align:right">
            <div style="font-weight:700;color:var(--primary)">${formatCurrency(t.value)}</div>
            <div style="font-size:.75rem;color:var(--accent)">Pago: ${formatCurrency(t.paid)}</div>
            ${t.value - t.paid > 0 ? `<div style="font-size:.75rem;color:var(--accent-danger)">Restante: ${formatCurrency(t.value - t.paid)}</div>` : ''}
            <span class="status-badge status-${t.status === 'completed' ? 'completed' : 'pending'}" style="margin-top:4px">
              ${t.status === 'completed' ? 'Concluído' : t.status === 'in_progress' ? 'Em andamento' : 'Pendente'}</span>
          </div>
        </div>
      `).join('')}
    </div>`}`;

  document.getElementById('addTreatBtn')?.addEventListener('click', () => {
    let isSubmitting = false;
    const modal = openModal({ title: 'Novo Tratamento', content: `
      <div class="form-group"><label>Procedimento *</label><input type="text" id="trProc"/></div>
      <div class="form-row">
        <div class="form-group"><label>Total de Sessões</label><input type="number" id="trSess" value="1" min="1"/></div>
        <div class="form-group"><label>Valor Total (R$)</label><input type="number" id="trValue" step="0.01" min="0"/></div>
      </div>
      <div class="form-group"><label>Dentista</label>
        <select id="trDentist">
          ${(getData().settings?.dentists || []).length === 0 ? '<option value="Recepção">Recepção</option>' : (getData().settings?.dentists || []).map(d => `<option value="${escapeHTML(d.name)}">${escapeHTML(d.name)}</option>`).join('')}
        </select></div>
    `, footer: `<button class="btn btn-secondary" id="cancelTrBtn">Cancelar</button>
      <button class="btn btn-primary" id="saveTrBtn">Salvar</button>` });
    modal.querySelector('#cancelTrBtn').onclick = () => modal.remove();
    modal.querySelector('#saveTrBtn').onclick = () => {
      if (isSubmitting) return;
      const proc = modal.querySelector('#trProc').value.trim();
      if (!proc) { toast.error('Informe o procedimento'); return; }
      isSubmitting = true;
      saveTreatment({ patientId, procedure: proc, totalSessions: Math.max(1, +modal.querySelector('#trSess').value || 1),
        completedSessions: 0, value: Math.max(0, Number(modal.querySelector('#trValue').value) || 0), paid: 0, dentist: modal.querySelector('#trDentist').value,
        status: 'in_progress', startDate: new Date().toISOString() });
      closeAllModals(); toast.success('Tratamento criado!');
      renderTratamentos(tc, patientId, getTreatments(patientId));
    };
  });
}

function renderFinanceiro(tc, transactions, totalPaid, totalPending) {
  const sorted = [...transactions].sort((a, b) => {
    const da = toLocalDateKey(a.date);
    const db = toLocalDateKey(b.date);
    if (da !== db) return db.localeCompare(da);
    return (new Date(b.createdAt || b.updatedAt || 0).getTime() || 0) - (new Date(a.createdAt || a.updatedAt || 0).getTime() || 0);
  });

  tc.innerHTML = `
    <div class="financial-summary">
      <div class="card fin-card income"><h3>${formatCurrency(totalPaid)}</h3><span>Total Pago</span></div>
      <div class="card fin-card expense"><h3>${formatCurrency(totalPending)}</h3><span>Pendente</span></div>
      <div class="card fin-card balance"><h3>${formatCurrency(totalPaid + totalPending)}</h3><span>Total Geral</span></div>
    </div>
    <div class="card">
      ${sorted.length === 0 ? '<div class="empty-state"><h3>Nenhuma transação</h3></div>' : `
      <table class="data-table"><thead><tr><th>Data</th><th>Descrição</th><th>Valor</th><th>Método</th><th>Status</th></tr></thead>
      <tbody>${sorted.map(t => `
        <tr><td>${formatDate(t.date)}</td><td>${escapeHTML(t.description)}</td>
        <td style="font-weight:600;color:${t.type==='income'?'var(--accent)':'var(--accent-danger)'}">${t.type==='income'?'+':'−'} ${formatCurrency(t.amount)}</td>
        <td>${escapeHTML(t.method||'-')}</td><td><span class="status-badge status-${t.status==='paid'?'completed':'pending'}">${t.status==='paid'?'Pago':'Pendente'}</span></td></tr>
      `).join('')}</tbody></table>`}
    </div>`;
}

function renderAgendamentos(tc, appointments) {
  const now = new Date();
  const totalAppts = appointments.length;
  const completedAppts = appointments.filter(a => a.status === 'completed').length;
  const faltasAppts = appointments.filter(a => isNoShow(a, now)).length;
  const sorted = [...appointments].sort((a,b) => toLocalDateKey(b.date).localeCompare(toLocalDateKey(a.date)) || (b.time||'').localeCompare(a.time||''));

  tc.innerHTML = `
    <!-- Mini Dashboard -->
    <div class="patient-appt-dashboard">
      <div class="patient-appt-dash-card patient-appt-dash-card--total">
        <div class="patient-appt-dash-icon patient-appt-dash-icon--total">
          ${icon('calendar', 22)}
        </div>
        <div class="patient-appt-dash-data">
          <div class="patient-appt-dash-count">${totalAppts}</div>
          <div class="patient-appt-dash-label">Consultas Marcadas</div>
        </div>
      </div>
      <div class="patient-appt-dash-card patient-appt-dash-card--faltas">
        <div class="patient-appt-dash-icon patient-appt-dash-icon--faltas">
          ${icon('alertCircle', 22)}
        </div>
        <div class="patient-appt-dash-data">
          <div class="patient-appt-dash-count">${faltasAppts}</div>
          <div class="patient-appt-dash-label">Faltas</div>
        </div>
      </div>
      <div class="patient-appt-dash-card patient-appt-dash-card--completed">
        <div class="patient-appt-dash-icon patient-appt-dash-icon--completed">
          ${icon('check', 22)}
        </div>
        <div class="patient-appt-dash-data">
          <div class="patient-appt-dash-count">${completedAppts}</div>
          <div class="patient-appt-dash-label">Consultas Realizadas</div>
        </div>
      </div>
    </div>

    <!-- Tabela de Agendamentos -->
    <div class="card">
    ${sorted.length === 0 ? '<div class="empty-state"><h3>Nenhum agendamento</h3></div>' : `
    <table class="data-table"><thead><tr><th>Data</th><th>Hora</th><th>Procedimento</th><th>Dentista</th><th>Status</th></tr></thead>
    <tbody>${sorted.map(a => {
      const noShow = isNoShow(a, now);
      const statusLabel = noShow ? 'Faltou' : a.status==='confirmed'?'Confirmado':a.status==='completed'?'Concluído':a.status==='cancelled'?'Cancelado':'Pendente';
      const statusClass = noShow ? 'cancelled' : a.status;
      return `
      <tr>
        <td>${formatDate(a.date)}</td>
        <td>${escapeHTML(a.time||'')}</td>
        <td>${escapeHTML(a.procedure)}</td>
        <td>${escapeHTML(a.dentist)}</td>
        <td><span class="status-badge status-${statusClass}">${statusLabel}</span></td>
      </tr>`;
    }).join('')}</tbody></table>`}
  </div>`;
}

function renderDocumentos(tc, patientId, documents, onUpdate) {
  const docTypes = ['RG', 'CPF', 'Contrato', 'Receita', 'Atestado', 'Laudo', 'Radiografia', 'Termo de Consentimento', 'Outro'];

  const grouped = {};
  documents.forEach(doc => {
    const type = doc.type || 'Outro';
    if (!grouped[type]) grouped[type] = [];
    grouped[type].push(doc);
  });

  tc.innerHTML = `
    <div style="display:flex;justify-content:flex-end;margin-bottom:16px">
      <button class="btn btn-primary btn-sm" id="addDocBtn">${icon('plus',14)} Adicionar Documento</button>
      <input type="file" id="docFileInput" accept="image/*,.pdf" style="display:none"/>
    </div>
    ${documents.length === 0 ? `
      <div class="card">
        <div class="empty-state">
          <h3>Nenhum documento</h3>
          <p>Adicione documentos como RG, CPF, contratos, receitas, laudos, etc.</p>
        </div>
      </div>
    ` : `
      <div style="display:flex;flex-direction:column;gap:20px;">
        ${Object.entries(grouped).map(([type, docs]) => `
          <div class="card">
            <h4 style="font-weight:600;margin-bottom:16px;display:flex;align-items:center;gap:8px;color:var(--primary);">
              ${icon('fileText', 16)} ${escapeHTML(type)}
              <span style="font-size:.75rem;background:var(--primary-bg);padding:2px 8px;border-radius:10px;font-weight:500;">${docs.length}</span>
            </h4>
            <div class="doc-grid">
              ${docs.map(doc => {
                const isPdf = doc.mimeType === 'application/pdf';
                return `
                  <div class="doc-card">
                    <div class="doc-card-preview" data-view="${doc.id}">
                      ${isPdf ? `
                        <div class="doc-pdf-icon">
                          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#e74c3c" stroke-width="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                          <span>PDF</span>
                        </div>
                      ` : `
                        <img src="${doc.data}" alt="${escapeHTML(doc.name)}" style="width:100%;height:100%;object-fit:cover;"/>
                      `}
                    </div>
                    <div class="doc-card-info">
                      <span class="doc-card-name" title="${escapeHTML(doc.name)}">${escapeHTML(doc.name)}</span>
                      <span class="doc-card-date">${formatDate(doc.createdAt)}</span>
                    </div>
                    <div class="doc-card-actions">
                      <button class="btn btn-icon btn-secondary btn-sm doc-view-btn" data-id="${doc.id}" title="Visualizar">${icon('eye', 14)}</button>
                      <button class="btn btn-icon btn-danger btn-sm doc-del-btn" data-id="${doc.id}" title="Excluir">${icon('trash', 14)}</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `}
  `;

  document.getElementById('addDocBtn')?.addEventListener('click', () => {
    let isSubmitting = false;
    const modal = openModal({
      title: 'Adicionar Documento',
      content: `
        <div class="form-group" style="margin-bottom:16px;">
          <label>Tipo de Documento</label>
          <select id="docType" class="input">
            ${docTypes.map(t => `<option value="${t}">${t}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label>Arquivo (PDF até 2MB ou Imagem)</label>
          <input type="file" id="docFileModal" accept="image/*,.pdf" class="input" />
        </div>
      `,
      footer: `<button class="btn btn-secondary" id="cancelDocBtn">Cancelar</button>
        <button class="btn btn-primary" id="saveDocBtn">Salvar</button>`
    });

    modal.querySelector('#cancelDocBtn').onclick = () => modal.remove();

    modal.querySelector('#saveDocBtn').onclick = async () => {
      if (isSubmitting) return;
      const file = modal.querySelector('#docFileModal').files[0];
      const docType = modal.querySelector('#docType').value;
      if (!file) { toast.error('Selecione um arquivo'); return; }

      if (file.type === 'application/pdf' && file.size > MAX_PDF_BYTES) {
        toast.error('PDF muito grande (máximo 2MB para não exceder o armazenamento local).');
        return;
      }

      isSubmitting = true;
      try {
        let dataUrl;
        let mimeType = file.type;
        if (file.type && file.type.startsWith('image/')) {
          // Comprime imagens de documentos para evitar estourar a cota do localStorage (~5MB)
          dataUrl = await compressImage(file, 1400, 0.78);
          mimeType = 'image/jpeg';
        } else {
          dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (ev) => resolve(ev.target.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        }

        saveDocument({
          patientId,
          type: docType,
          name: file.name,
          data: dataUrl,
          mimeType
        });
        closeAllModals();
        toast.success('Documento adicionado!');
        if (onUpdate) onUpdate();
        renderDocumentos(tc, patientId, getDocuments(patientId), onUpdate);
      } catch {
        isSubmitting = false;
        toast.error('Erro ao processar o documento.');
      }
    };
  });

  tc.querySelectorAll('.doc-view-btn, [data-view]').forEach(el => {
    el.onclick = (e) => {
      const docId = e.currentTarget.dataset.id || e.currentTarget.dataset.view;
      const doc = getDocuments(patientId).find(d => d.id === docId);
      if (!doc) return;

      if (doc.mimeType === 'application/pdf') {
        const win = window.open();
        if (win) win.document.write(`<iframe src="${doc.data}" style="width:100%;height:100%;border:none;" frameborder="0"></iframe>`);
      } else {
        openModal({
          title: escapeHTML(doc.name),
          size: 'lg',
          content: `<div style="text-align:center;"><img src="${doc.data}" style="max-width:100%;max-height:70vh;border-radius:8px;"/></div>`,
          footer: `<button class="btn btn-secondary" onclick="this.closest('.modal-backdrop')?.remove()">Fechar</button>`
        });
      }
    };
  });

  tc.querySelectorAll('.doc-del-btn').forEach(btn => {
    btn.onclick = () => {
      if (confirm('Excluir este documento?')) {
        deleteDocument(btn.dataset.id);
        toast.success('Documento excluído!');
        if (onUpdate) onUpdate();
        renderDocumentos(tc, patientId, getDocuments(patientId), onUpdate);
      }
    };
  });
}
