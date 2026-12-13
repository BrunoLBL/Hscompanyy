import { icon } from '../utils/icons.js';
import { formatDate, formatPhone, formatCPF, getInitials, getAge, debounce, escapeHTML } from '../utils/helpers.js';
import { getPatients, savePatient, deletePatient, getPatientLinksSummary, getRecallPatients, getClinicInfo } from '../modules/store.js';
import { navigate } from '../modules/router.js';
import { openModal, closeAllModals } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { paginate, renderPagination, bindPagination } from '../components/pagination.js';

export function renderPatients(container) {
  let searchTerm = '';
  let statusFilter = 'all';
  let viewTab = 'list'; // 'list' | 'recall'
  let currentPage = 1;

  function render() {
    const allPatients = getPatients();
    const recallItems = getRecallPatients(180);
    const clinicName = getClinicInfo().clinicName || 'HS Corp';

    if (viewTab === 'recall') {
      let filteredRecall = recallItems;
      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        filteredRecall = filteredRecall.filter(r =>
          (r.patient.name && r.patient.name.toLowerCase().includes(q)) ||
          (r.patient.cpf && r.patient.cpf.includes(q))
        );
      }
      const pgInfo = paginate(filteredRecall, currentPage, 20);
      currentPage = pgInfo.page;
      const pageData = pgInfo.pageItems;

      container.innerHTML = `
        <div class="page-title-bar">
          <div><h2>Pacientes</h2><p>${allPatients.length} cadastrados · ${recallItems.length} para retorno preventivo (6+ meses)</p></div>
          <button class="btn btn-primary" id="addPatientBtn">${icon('plus',16)} Novo Paciente</button>
        </div>

        <div class="tabs" style="margin-bottom:16px">
          <button class="tab-btn" data-ptab="list">Todos os Pacientes (${allPatients.length})</button>
          <button class="tab-btn active" data-ptab="recall">${icon('repeat', 14)} Retorno Preventivo — Recall 6m (${recallItems.length})</button>
        </div>

        <div class="card" style="border-left:4px solid var(--primary)">
          <div class="list-header">
            <div class="filter-group">
              <div class="header-search" style="position:relative">
                ${icon('search',16)}
                <input type="text" id="patientSearch" placeholder="Buscar no recall..." value="${escapeHTML(searchTerm)}" style="width:260px"/>
              </div>
            </div>
            <span style="font-size:.8rem;color:var(--text-muted)">Pacientes ativos sem consulta há mais de 6 meses</span>
          </div>

          ${filteredRecall.length === 0 ? '<div class="empty-state"><h3>Nenhum paciente pendente de retorno!</h3><p>Todos os pacientes ativos passaram em consulta nos últimos 6 meses ou já têm agendamento futuro.</p></div>' : `
          <div style="overflow-x:auto">
            <table class="data-table">
              <thead><tr><th>Paciente</th><th>Telefone</th><th>Última Visita</th><th>Tempo Ausente</th><th style="width:210px">Ações de Retorno</th></tr></thead>
              <tbody>
                ${pageData.map(r => {
                  const p = r.patient;
                  const cleanPhone = (p.phone || '').replace(/\D/g, '');
                  const msg = encodeURIComponent(`Olá ${p.name.split(' ')[0]}! Aqui é da ${clinicName}. Já faz um tempinho desde sua última visita odontológica! Que tal agendar sua limpeza e avaliação preventiva de rotina?`);
                  const waUrl = cleanPhone ? `https://wa.me/55${cleanPhone}?text=${msg}` : '';
                  const months = Math.floor(r.daysSince / 30);
                  return `
                    <tr>
                      <td>
                        <div style="display:flex;align-items:center;gap:12px;cursor:pointer" onclick="location.hash='#/prontuario/${p.id}'">
                          <div class="patient-avatar">${getInitials(p.name)}</div>
                          <div><div style="font-weight:600">${escapeHTML(p.name)}</div>
                          <div style="font-size:.72rem;color:var(--text-muted)">${escapeHTML(p.email||'')}</div></div>
                        </div>
                      </td>
                      <td style="font-size:.82rem">${formatPhone(p.phone) || '-'}</td>
                      <td>${formatDate(r.lastVisitDate)}</td>
                      <td><span class="status-badge status-pending">${months} meses (${r.daysSince} dias)</span></td>
                      <td>
                        <div class="action-cell">
                          ${waUrl ? `<a href="${waUrl}" target="_blank" title="Chamar no WhatsApp" style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;background:#25D366;color:#fff;text-decoration:none">${icon('messageCircle',14)}</a>` : ''}
                          <button title="Agendar retorno" data-sched-pat="${p.id}" style="color:var(--primary);border-color:var(--primary)">${icon('calendar',15)}</button>
                          <button title="Ver prontuário" onclick="location.hash='#/prontuario/${p.id}'">${icon('eye',15)}</button>
                        </div>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
          ${renderPagination(pgInfo, 'patients-recall', 'pacientes para retorno')}
          `}
        </div>
      `;

      bindCommonEvents();
      bindPagination(container, 'patients-recall', (newPage) => { currentPage = newPage; render(); });
      container.querySelectorAll('[data-sched-pat]').forEach(btn => {
        btn.onclick = () => {
          sessionStorage.setItem('hscorp_prefill_appt_patient', btn.dataset.schedPat);
          navigate('/agenda');
        };
      });
      return;
    }

    let patients = [...allPatients];
    if (searchTerm) patients = patients.filter(p => (p.name && p.name.toLowerCase().includes(searchTerm)) || (p.cpf && p.cpf.includes(searchTerm)));
    if (statusFilter !== 'all') patients = patients.filter(p => p.status === statusFilter);
    patients.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

    const pgInfo = paginate(patients, currentPage, 20);
    currentPage = pgInfo.page;
    const pageData = pgInfo.pageItems;

    container.innerHTML = `
      <div class="page-title-bar">
        <div><h2>Pacientes</h2><p>${allPatients.length} pacientes cadastrados</p></div>
        <button class="btn btn-primary" id="addPatientBtn">${icon('plus',16)} Novo Paciente</button>
      </div>

      <div class="tabs" style="margin-bottom:16px">
        <button class="tab-btn active" data-ptab="list">Todos os Pacientes (${allPatients.length})</button>
        <button class="tab-btn" data-ptab="recall">${icon('repeat', 14)} Retorno Preventivo — Recall 6m (${recallItems.length})</button>
      </div>

      <div class="card">
        <div class="list-header">
          <div class="filter-group">
            <div class="header-search" style="position:relative">
              ${icon('search',16)}
              <input type="text" id="patientSearch" placeholder="Buscar por nome ou CPF..." value="${escapeHTML(searchTerm)}" style="width:260px"/>
            </div>
            <select id="statusFilter">
              <option value="all" ${statusFilter==='all'?'selected':''}>Todos</option>
              <option value="active" ${statusFilter==='active'?'selected':''}>Ativos</option>
              <option value="inactive" ${statusFilter==='inactive'?'selected':''}>Inativos / Arquivados</option>
            </select>
          </div>
          <span style="font-size:.8rem;color:var(--text-muted)">${patients.length} resultados</span>
        </div>
        ${patients.length === 0 ? '<div class="empty-state"><h3>Nenhum paciente encontrado</h3><p>Cadastre um novo paciente para começar</p></div>' : `
        <div style="overflow-x:auto">
          <table class="data-table">
            <thead><tr>
              <th>Paciente</th><th>CPF</th><th>Telefone</th><th>Idade</th><th>Status</th><th>Tags</th><th style="width:140px">Ações</th>
            </tr></thead>
            <tbody>
              ${pageData.map(p => {
                const hasAlerts = hasHealthAlert(p.anamnesis);
                return `
                <tr>
                  <td>
                    <div style="display:flex;align-items:center;gap:12px;cursor:pointer" onclick="location.hash='#/prontuario/${p.id}'">
                      <div class="patient-avatar">${getInitials(p.name)}</div>
                      <div>
                        <div style="font-weight:600;display:flex;align-items:center;gap:6px">
                          ${escapeHTML(p.name)}
                          ${hasAlerts ? `<span title="Paciente possui alertas na Anamnese" style="color:var(--accent-danger);display:inline-flex">${icon('heart', 13)}</span>` : ''}
                        </div>
                        <div style="font-size:.72rem;color:var(--text-muted)">${escapeHTML(p.email||'')}</div>
                      </div>
                    </div>
                  </td>
                  <td style="font-size:.82rem">${formatCPF(p.cpf)}</td>
                  <td style="font-size:.82rem">${formatPhone(p.phone)}</td>
                  <td>${p.birth ? getAge(p.birth) + ' anos' : '-'}</td>
                  <td><span class="status-badge status-${p.status}">${p.status==='active'?'Ativo':'Inativo'}</span></td>
                  <td>${(p.tags||[]).map(t=>`<span style="background:var(--primary-bg);color:var(--primary);padding:2px 8px;border-radius:10px;font-size:.7rem;font-weight:600;margin-right:4px">${escapeHTML(t)}</span>`).join('')}</td>
                  <td>
                    <div class="action-cell">
                      <button title="Ver prontuário" onclick="location.hash='#/prontuario/${p.id}'">${icon('eye',16)}</button>
                      <button title="Editar" data-edit="${p.id}">${icon('edit',16)}</button>
                      <button title="Arquivar ou excluir" data-delete="${p.id}">${icon('archive',16)}</button>
                    </div>
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${renderPagination(pgInfo, 'patients', 'pacientes')}
        `}
      </div>
    `;

    bindCommonEvents();
    document.getElementById('statusFilter')?.addEventListener('change', e => {
      statusFilter = e.target.value;
      currentPage = 1;
      render();
    });
    bindPagination(container, 'patients', (newPage) => { currentPage = newPage; render(); });

    container.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      const p = getPatients().find(x => x.id === b.dataset.edit);
      if (p) openPatientForm(p);
    }));

    // Proteção inteligente: recomenda arquivar se houver histórico vinculado (evita registros órfãos!)
    container.querySelectorAll('[data-delete]').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      const pat = getPatients().find(x => x.id === b.dataset.delete);
      if (!pat) return;
      const links = getPatientLinksSummary(pat.id);

      if (links.total === 0) {
        if (confirm(`Excluir o paciente "${pat.name}"? (Não possui consultas ou histórico vinculado.)`)) {
          deletePatient(pat.id);
          toast.success('Paciente excluído com sucesso');
          render();
        }
        return;
      }

      const modal = openModal({
        title: 'Proteção de Histórico Clínico/Financeiro',
        content: `
          <div style="display:flex;gap:14px;align-items:flex-start;padding:12px;background:rgba(245,166,35,.08);border:1px solid rgba(245,166,35,.3);border-radius:10px;margin-bottom:14px">
            <div style="color:var(--accent-warn);flex-shrink:0">${icon('shield', 26)}</div>
            <div style="font-size:.88rem;line-height:1.5">
              <strong>${escapeHTML(pat.name)}</strong> possui <strong>${links.total} registro${links.total !== 1 ? 's' : ''} vinculado${links.total !== 1 ? 's' : ''}</strong>
              (${[
                links.transactions ? `${links.transactions} lançamento(s) financeiro(s)` : '',
                links.appointments ? `${links.appointments} consulta(s)` : '',
                links.treatments ? `${links.treatments} tratamento(s)` : '',
                links.clinicalRecords ? `${links.clinicalRecords} registro(s) clínico(s)` : ''
              ].filter(Boolean).join(', ')}).
              <br/><br/>
              <strong>Recomendamos Arquivar (Inativar)</strong> para preservar a integridade do caixa e do prontuário legal.
            </div>
          </div>
        `,
        footer: `
          <button class="btn btn-secondary" id="cancelArchPatBtn">Cancelar</button>
          <button class="btn btn-danger btn-sm" id="forceDeletePatBtn">Excluir definitivamente</button>
          <button class="btn btn-primary" id="archivePatBtn">${icon('archive', 14)} Arquivar (Recomendado)</button>
        `
      });
      modal.querySelector('#cancelArchPatBtn').onclick = () => modal.remove();
      modal.querySelector('#archivePatBtn').onclick = () => {
        savePatient({ ...pat, status: 'inactive' });
        closeAllModals();
        toast.success(`${pat.name} foi arquivado (inativado) com histórico preservado!`);
        render();
      };
      modal.querySelector('#forceDeletePatBtn').onclick = () => {
        if (confirm('Confirma a exclusão definitiva mesmo com histórico vinculado?')) {
          deletePatient(pat.id);
          closeAllModals();
          toast.success('Paciente excluído.');
          render();
        }
      };
    }));
  }

  function bindCommonEvents() {
    document.getElementById('addPatientBtn')?.addEventListener('click', () => openPatientForm());
    document.getElementById('patientSearch')?.addEventListener('input', debounce(e => {
      searchTerm = e.target.value.toLowerCase();
      currentPage = 1;
      render();
    }, 250));
    container.querySelectorAll('[data-ptab]').forEach(btn => {
      btn.onclick = () => {
        viewTab = btn.dataset.ptab;
        currentPage = 1;
        render();
      };
    });
  }

  render();
}

export function hasHealthAlert(anamnesis) {
  if (!anamnesis) return false;
  return !!(
    anamnesis.hasAllergy || anamnesis.allergies ||
    anamnesis.hypertension || anamnesis.diabetes ||
    anamnesis.heartDisease || anamnesis.anticoagulants ||
    anamnesis.pregnant || anamnesis.bleedingRisk
  );
}

export function openPatientForm(patient = null) {
  const isEdit = !!patient;
  const p = patient || { name:'',cpf:'',phone:'',email:'',birth:'',gender:'',address:'',status:'active',tags:[],notes:'',isDefaulter:false };

  const modal = openModal({
    title: isEdit ? 'Editar Paciente' : 'Novo Paciente',
    size: 'lg',
    content: `
      <div class="form-row">
        <div class="form-group"><label>Nome Completo *</label><input type="text" id="pName" value="${escapeHTML(p.name)}" required/></div>
        <div class="form-group"><label>CPF</label><input type="text" id="pCpf" value="${escapeHTML(p.cpf||'')}" maxlength="14"/></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Telefone</label><input type="text" id="pPhone" value="${escapeHTML(p.phone||'')}" placeholder="(00) 00000-0000"/></div>
        <div class="form-group"><label>Email</label><input type="email" id="pEmail" value="${escapeHTML(p.email||'')}"/></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Data de Nascimento</label><input type="date" id="pBirth" value="${p.birth||''}"/></div>
        <div class="form-group"><label>Gênero</label>
          <select id="pGender"><option value="">Selecione</option><option value="M" ${p.gender==='M'?'selected':''}>Masculino</option><option value="F" ${p.gender==='F'?'selected':''}>Feminino</option><option value="O" ${p.gender==='O'?'selected':''}>Outro</option></select>
        </div>
      </div>
      <div class="form-group"><label>Endereço</label><input type="text" id="pAddress" value="${escapeHTML(p.address||'')}"/></div>
      <div class="form-row">
        <div class="form-group"><label>Status</label>
          <select id="pStatus"><option value="active" ${p.status==='active'?'selected':''}>Ativo</option><option value="inactive" ${p.status==='inactive'?'selected':''}>Inativo / Arquivado</option></select>
        </div>
        <div class="form-group"><label>Inadimplência Manual</label>
          <select id="pDefaulter">
            <option value="false" ${p.isDefaulter!==true?'selected':''}>Não (automático pelo Financeiro)</option>
            <option value="true" ${p.isDefaulter===true?'selected':''}>Sim (marcar manualmente)</option>
          </select>
        </div>
      </div>
      <div class="form-group"><label>Tags (opcional — separadas por vírgula)</label><input type="text" id="pTags" value="${escapeHTML((p.tags||[]).join(', '))}" placeholder="Ex: PARTICULAR, CONVENIO, VIP"/></div>
      <div class="form-group"><label>Observações</label><textarea id="pNotes" rows="3">${escapeHTML(p.notes||'')}</textarea></div>
    `,
    footer: `<button class="btn btn-secondary" id="cancelPatient">Cancelar</button><button class="btn btn-primary" id="savePatient">${isEdit?'Salvar Alterações':'Cadastrar'}</button>`
  });

  let isSavingPatient = false;
  modal.querySelector('#cancelPatient').onclick = () => closeAllModals();
  modal.querySelector('#savePatient').onclick = () => {
    if (isSavingPatient) return;
    const name = modal.querySelector('#pName').value.trim();
    if (!name) { toast.error('Nome é obrigatório'); return; }

    const isDefaulter = modal.querySelector('#pDefaulter').value === 'true';
    const tagsInput = modal.querySelector('#pTags').value;
    const parsedTags = tagsInput.split(',').map(t => t.trim().toUpperCase()).filter(Boolean);
    const tagsArray = parsedTags.length > 0 ? parsedTags : ['PARTICULAR'];

    isSavingPatient = true;
    const data = {
      ...p,
      name,
      cpf: modal.querySelector('#pCpf').value.replace(/\D/g,''),
      phone: modal.querySelector('#pPhone').value.replace(/\D/g,''),
      email: modal.querySelector('#pEmail').value.trim(),
      birth: modal.querySelector('#pBirth').value,
      gender: modal.querySelector('#pGender').value,
      address: modal.querySelector('#pAddress').value.trim(),
      status: modal.querySelector('#pStatus').value,
      tags: tagsArray,
      notes: modal.querySelector('#pNotes').value.trim(),
      isDefaulter
    };
    savePatient(data);
    closeAllModals();
    toast.success(isEdit ? 'Paciente atualizado!' : 'Paciente cadastrado!');

    if (isDefaulter) {
      navigate('/inadimplentes');
    } else {
      navigate('/pacientes');
    }
  };
}
