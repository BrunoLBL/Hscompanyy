import { generateId, localDateStr } from '../utils/helpers.js';
import { createClient } from '@supabase/supabase-js';

const STORE_KEY = 'hscorp_data';
const STORE_REV_KEY = 'hscorp_data_rev';
const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 dias para evitar ressurreição de itens deletados

// Configuração do Supabase
const supabaseUrl = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) || '';
const supabaseKey = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) || '';
const supabase = (supabaseUrl && supabaseKey) ? createClient(supabaseUrl, supabaseKey) : null;

// Identificador único desta instância (aba do navegador) — para ignorar nossos próprios updates no Realtime
const _instanceId = generateId();
let _isSaving = false;
let _syncInFlight = false;
let _syncQueued = false;
let _realtimePending = false;
let _localRevision = 0;
let _lastKnownRev = null;
let _autoHealCount = 0;
let _realtimeChannel = null;
let _storageListenerBound = false;
let _unloadListenersBound = false;
let _quotaToastCooldown = 0;

function hasStorage() {
  return typeof localStorage !== 'undefined';
}

function hasWindow() {
  return typeof window !== 'undefined';
}

function getAll() {
  if (!hasStorage()) return null;
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || null; } catch { return null; }
}

function isValidId(id) {
  return typeof id === 'string' && id.trim().length > 0;
}

// ─── Sincronização com Nuvem (Supabase) ──────────────────
let _syncTimeout = null;
export let lastSyncTime = null;
export let syncStatus = 'idle'; // 'idle' | 'syncing' | 'success' | 'error'

async function syncToSupabase(data) {
  if (!supabase) return false;
  try {
    const { error } = await supabase.from('app_state').upsert({ id: 1, data });
    if (error) throw error;
    return true;
  } catch (err) {
    console.error('Erro na sync Supabase:', err);
    return false;
  }
}

async function loadFromSupabase() {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.from('app_state').select('data').eq('id', 1).single();
    if (error && error.code !== 'PGRST116') throw error; // ignora row not found
    return data?.data || null;
  } catch (err) {
    console.warn('Erro ao ler do Supabase:', err);
    return null;
  }
}

// ─── Coleções e Sanitização ──────────────────────────────
// Coleções que são arrays de objetos com campo 'id'
const COLLECTIONS = [
  'patients', 'appointments', 'transactions', 'inventory', 'attendances',
  'cancelledAttendances', 'clinicalRecords', 'treatments', 'photos',
  'documents', 'inventoryNotifications', 'systemLogs'
];

function sanitizeCollection(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Map();
  const result = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue;
    const item = { ...raw };
    if (!isValidId(item.id)) {
      // Corrige registros legados sem ID para impedir sobrescrita (undefined === undefined)
      item.id = generateId();
    } else if (seen.has(item.id)) {
      const prev = seen.get(item.id);
      // Se forem registros distintos com ID colidido por bug legado, preserva ambos atribuindo novo ID
      if (JSON.stringify(prev) !== JSON.stringify(item)) {
        item.id = generateId();
      } else {
        continue;
      }
    }
    seen.set(item.id, item);
    result.push(item);
  }
  return result;
}

export function sanitizeData(data) {
  if (!data || typeof data !== 'object') return getEmptyInitialData();
  for (const col of COLLECTIONS) {
    data[col] = sanitizeCollection(data[col]);
  }
  if (!data.settings || typeof data.settings !== 'object') data.settings = {};
  if (!data.settings.clinicName) data.settings.clinicName = 'HS Corp';
  normalizeDentists(data);
  data.settings.dentists = sanitizeCollection(data.settings.dentists);
  data.settings.users = sanitizeCollection(data.settings.users);
  if (!data.odontograms || typeof data.odontograms !== 'object') data.odontograms = {};
  if (!data._odontogramUpdatedAt || typeof data._odontogramUpdatedAt !== 'object') data._odontogramUpdatedAt = {};
  if (!Array.isArray(data._deletions)) data._deletions = [];
  return data;
}

// ─── Deep Merge Multi-Usuário ────────────────────────────
function getRecordTimestamp(item) {
  if (!item) return 0;
  const ts = item.updatedAt || item.createdAt || item.cancelledAt || item.timestamp || item.date || item.startDate;
  const parsed = ts ? new Date(ts).getTime() : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

function mergeCollections(localArr, remoteArr, deletedIds) {
  const map = new Map();

  // Adiciona itens remotos primeiro (sanitizando IDs ausentes)
  for (const raw of (Array.isArray(remoteArr) ? remoteArr : [])) {
    if (!raw || typeof raw !== 'object') continue;
    const item = isValidId(raw.id) ? raw : { ...raw, id: generateId() };
    if (!deletedIds.has(item.id)) {
      map.set(item.id, item);
    }
  }

  // Sobrepõe com itens locais (mais recente vence)
  for (const raw of (Array.isArray(localArr) ? localArr : [])) {
    if (!raw || typeof raw !== 'object') continue;
    const item = isValidId(raw.id) ? raw : { ...raw, id: generateId() };
    if (deletedIds.has(item.id)) continue;

    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else {
      const localTime = getRecordTimestamp(item);
      const remoteTime = getRecordTimestamp(existing);
      if (localTime >= remoteTime) {
        map.set(item.id, item);
      }
    }
  }

  return Array.from(map.values());
}

export function deepMergeData(local, remote) {
  if (!local) return remote ? sanitizeData(remote) : null;
  if (!remote) return sanitizeData(local);

  const merged = { ...local };

  // Combina tombstones de deleções de ambos os lados (mantém o deletedAt mais recente)
  const localDeletions = Array.isArray(local._deletions) ? local._deletions : [];
  const remoteDeletions = Array.isArray(remote._deletions) ? remote._deletions : [];
  const deletionMap = new Map();
  for (const d of [...remoteDeletions, ...localDeletions]) {
    if (!d || !isValidId(d.id)) continue;
    const existing = deletionMap.get(d.id);
    if (!existing || new Date(d.deletedAt).getTime() > new Date(existing.deletedAt).getTime()) {
      deletionMap.set(d.id, d);
    }
  }

  // Limpa tombstones antigos (> 90 dias)
  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
  merged._deletions = Array.from(deletionMap.values()).filter(d => {
    const t = new Date(d.deletedAt).getTime();
    return Number.isFinite(t) && t > cutoff;
  });

  const deletedIds = new Set(merged._deletions.map(d => d.id));

  // Merge cada coleção de registros por ID
  for (const col of COLLECTIONS) {
    const localArr = local[col] || [];
    const remoteArr = remote[col] || [];
    merged[col] = mergeCollections(localArr, remoteArr, deletedIds);
  }

  // Limita systemLogs para manter payload enxuto
  if (merged.systemLogs.length > 1000) {
    merged.systemLogs.sort((a, b) => getRecordTimestamp(a) - getRecordTimestamp(b));
    merged.systemLogs = merged.systemLogs.slice(-1000);
  }

  // Merge settings (dentists E users passam por merge por ID!)
  merged.settings = { ...(remote.settings || {}), ...(local.settings || {}) };
  merged.settings.dentists = mergeCollections(
    local.settings?.dentists || [],
    remote.settings?.dentists || [],
    deletedIds
  );
  merged.settings.users = mergeCollections(
    local.settings?.users || [],
    remote.settings?.users || [],
    deletedIds
  );

  // Merge odontograms por paciente respeitando timestamp mais recente
  const localOdo = local.odontograms || {};
  const remoteOdo = remote.odontograms || {};
  const localOdoTs = local._odontogramUpdatedAt || {};
  const remoteOdoTs = remote._odontogramUpdatedAt || {};
  const allOdoKeys = new Set([...Object.keys(remoteOdo), ...Object.keys(localOdo)]);
  merged.odontograms = {};
  merged._odontogramUpdatedAt = {};

  for (const pid of allOdoKeys) {
    if (deletedIds.has(pid)) continue;
    const hasL = Object.prototype.hasOwnProperty.call(localOdo, pid);
    const hasR = Object.prototype.hasOwnProperty.call(remoteOdo, pid);
    if (hasL && !hasR) {
      merged.odontograms[pid] = localOdo[pid];
      if (localOdoTs[pid]) merged._odontogramUpdatedAt[pid] = localOdoTs[pid];
    } else if (!hasL && hasR) {
      merged.odontograms[pid] = remoteOdo[pid];
      if (remoteOdoTs[pid]) merged._odontogramUpdatedAt[pid] = remoteOdoTs[pid];
    } else {
      const lt = localOdoTs[pid] ? new Date(localOdoTs[pid]).getTime() : 0;
      const rt = remoteOdoTs[pid] ? new Date(remoteOdoTs[pid]).getTime() : 0;
      if (lt >= rt) {
        merged.odontograms[pid] = localOdo[pid];
        if (localOdoTs[pid] || remoteOdoTs[pid]) merged._odontogramUpdatedAt[pid] = localOdoTs[pid] || remoteOdoTs[pid];
      } else {
        merged.odontograms[pid] = remoteOdo[pid];
        merged._odontogramUpdatedAt[pid] = remoteOdoTs[pid];
      }
    }
  }

  merged._lastModified = new Date().toISOString();
  return merged;
}

/**
 * Detecta se o estado mesclado contém registros novos, mais recentes ou deleções
 * que estão ausentes no snapshot remoto (ex: Lost Update quando 2 PCs gravam quase juntos).
 */
export function hasMissingRemoteRecords(merged, remote) {
  if (!merged || !remote) return false;

  const checkArrays = (mArr, rArr) => {
    const rMap = new Map();
    for (const item of (Array.isArray(rArr) ? rArr : [])) {
      if (item && isValidId(item.id)) rMap.set(item.id, item);
    }
    for (const item of (Array.isArray(mArr) ? mArr : [])) {
      if (!item || !isValidId(item.id)) continue;
      const rItem = rMap.get(item.id);
      if (!rItem) return true;
      if (getRecordTimestamp(item) > getRecordTimestamp(rItem)) return true;
    }
    return false;
  };

  for (const col of COLLECTIONS) {
    if (col === 'systemLogs') continue; // logs não precisam disparar re-sync em loop
    if (checkArrays(merged[col], remote[col])) return true;
  }
  if (checkArrays(merged.settings?.dentists, remote.settings?.dentists)) return true;
  if (checkArrays(merged.settings?.users, remote.settings?.users)) return true;

  // Verifica se o remoto ainda contém algum registro que foi deletado localmente
  const deletedIds = new Set((merged._deletions || []).map(d => d.id));
  if (deletedIds.size > 0) {
    for (const col of COLLECTIONS) {
      if (col === 'systemLogs') continue;
      if ((remote[col] || []).some(item => item && deletedIds.has(item.id))) return true;
    }
    if ((remote.settings?.dentists || []).some(item => item && deletedIds.has(item.id))) return true;
    if ((remote.settings?.users || []).some(item => item && deletedIds.has(item.id))) return true;
  }

  // Verifica odontogramas mais recentes
  const mTs = merged._odontogramUpdatedAt || {};
  const rTs = remote._odontogramUpdatedAt || {};
  for (const pid of Object.keys(mTs)) {
    const mt = new Date(mTs[pid]).getTime();
    const rt = rTs[pid] ? new Date(rTs[pid]).getTime() : 0;
    if (mt > rt) return true;
  }

  return false;
}

// ─── Persistência Local Segura (Protegida contra QuotaExceededError) ──
function safePersistLocal(data) {
  if (!hasStorage() || !data) return true;
  const revToken = `${data._instanceId || _instanceId}:${data._lastModified || Date.now()}:${_localRevision}`;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
    localStorage.setItem(STORE_REV_KEY, revToken);
    _lastKnownRev = revToken;
    return true;
  } catch (err) {
    // Se estourou a cota (~5MB), tenta aparar systemLogs antigos primeiro
    if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
      console.warn('⚠️ localStorage cheio — compactando logs antigos para liberar espaço...');
      try {
        if (Array.isArray(data.systemLogs) && data.systemLogs.length > 50) {
          data.systemLogs = data.systemLogs.slice(-50);
          localStorage.setItem(STORE_KEY, JSON.stringify(data));
          localStorage.setItem(STORE_REV_KEY, revToken);
          _lastKnownRev = revToken;
          return true;
        }
      } catch { /* continua para aviso */ }

      const now = Date.now();
      if (hasWindow() && now - _quotaToastCooldown > 10000) {
        _quotaToastCooldown = now;
        window.dispatchEvent(new CustomEvent('hscorp:storage-quota'));
      }
      console.error('❌ Quota do localStorage atingida! Dados mantidos em memória e enviados à nuvem.');
      return false;
    }
    console.error('Erro ao salvar no localStorage:', err);
    return false;
  }
}

// ─── Sincronização Multi-Aba (Mesmo Navegador) ───────────
function syncFromDiskIfChanged() {
  if (!hasStorage()) return _data;
  const diskRev = localStorage.getItem(STORE_REV_KEY);
  if (!_data) {
    const disk = getAll();
    if (disk) {
      _data = sanitizeData(disk);
      _lastKnownRev = diskRev;
    }
    return _data;
  }
  if (diskRev && diskRev !== _lastKnownRev) {
    const disk = getAll();
    if (disk) {
      _data = deepMergeData(_data, disk);
      _lastKnownRev = diskRev;
    }
  }
  return _data;
}

function getLatestLocalData() {
  syncFromDiskIfChanged();
  return _data || getAll();
}

function bindBrowserListeners() {
  if (!hasWindow()) return;

  // Escuta alterações feitas por OUTRA ABA do mesmo navegador em tempo real
  if (!_storageListenerBound) {
    _storageListenerBound = true;
    window.addEventListener('storage', (e) => {
      if (e.key !== STORE_KEY && e.key !== STORE_REV_KEY) return;
      const disk = getAll();
      if (!disk) return;
      if (disk._instanceId === _instanceId) return;
      _data = _data ? deepMergeData(_data, disk) : sanitizeData(disk);
      _lastKnownRev = localStorage.getItem(STORE_REV_KEY);
      window.dispatchEvent(new CustomEvent('hscorp:data-updated', { detail: { source: 'tab' } }));
    });
  }

  // Tenta sincronizar imediatamente se o usuário trocar de aba ou fechar logo após salvar
  if (!_unloadListenersBound) {
    _unloadListenersBound = true;
    window.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && (_syncTimeout || _syncQueued)) {
        if (_syncTimeout) { clearTimeout(_syncTimeout); _syncTimeout = null; }
        performSync();
      }
    });
    window.addEventListener('beforeunload', (e) => {
      if (supabase && (_syncTimeout || _syncInFlight || _syncQueued)) {
        if (_syncTimeout) { clearTimeout(_syncTimeout); _syncTimeout = null; }
        performSync();
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }
}

// ─── Motor de Sincronização Serializado (Imune a Race Condition) ──
async function performSync() {
  if (!supabase) { syncStatus = 'success'; return true; }
  if (_syncInFlight) {
    _syncQueued = true;
    return false;
  }

  _syncInFlight = true;
  _isSaving = true;
  syncStatus = 'syncing';

  try {
    // 1. Busca dados mais recentes do Supabase
    const remoteData = await loadFromSupabase();

    // 2. Captura a revisão e o estado local MAIS RECENTE (já após o await!)
    const snapshotRev = _localRevision;
    const localData = getLatestLocalData();
    if (!localData) return false;

    const merged = remoteData ? deepMergeData(localData, remoteData) : sanitizeData(localData);
    merged._instanceId = _instanceId;
    merged._lastModified = new Date().toISOString();

    // 3. Salva resultado do merge no Supabase
    const ok = await syncToSupabase(merged);
    if (ok) {
      // 4. CRÍTICO: Se o usuário fez outra gravação ENQUANTO syncToSupabase estava em voo,
      //    NUNCA sobrescreve `_data` nem `localStorage` com `merged` desatualizado!
      const currentLocal = getLatestLocalData();
      const finalData = (_localRevision !== snapshotRev && currentLocal)
        ? deepMergeData(currentLocal, merged)
        : merged;

      _data = finalData;
      safePersistLocal(finalData);
      lastSyncTime = new Date().toISOString();
      syncStatus = 'success';
      _autoHealCount = 0;

      if (_localRevision !== snapshotRev) {
        // Houve nova escrita durante o upload — agenda imediatamente novo ciclo para enviá-la
        _syncQueued = true;
      }
      console.log('💾 Dados sincronizados com merge seguro');
      return true;
    } else {
      syncStatus = 'error';
      return false;
    }
  } catch (err) {
    console.error('Erro na sync com merge:', err);
    syncStatus = 'error';
    return false;
  } finally {
    _isSaving = false;
    _syncInFlight = false;

    if (_syncQueued) {
      _syncQueued = false;
      setTimeout(() => performSync(), 80);
    } else if (_realtimePending) {
      _realtimePending = false;
      setTimeout(() => handleRealtimeUpdate(), 80);
    }
  }
}

function syncToServer(data, delayMs = 800) {
  if (!supabase) { syncStatus = 'success'; return; }
  if (_syncInFlight) {
    // Já existe um upload em andamento — marca na fila para rodar logo ao terminar
    _syncQueued = true;
    return;
  }
  if (_syncTimeout) clearTimeout(_syncTimeout);
  _syncTimeout = setTimeout(() => {
    _syncTimeout = null;
    performSync();
  }, delayMs);
}

// Sync imediata com merge — para usar antes de reload (troca de perfil / logout / import)
export async function flushSync() {
  if (_syncTimeout) { clearTimeout(_syncTimeout); _syncTimeout = null; }
  const localData = getLatestLocalData();
  if (!localData) return false;

  if (supabase) {
    // Se houver sync em andamento, aguarda finalizar e roda mais uma passada
    let safetyWait = 0;
    while (_syncInFlight && safetyWait < 50) {
      await new Promise(r => setTimeout(r, 100));
      safetyWait++;
    }
    const ok = await performSync();
    if (ok && typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('hscorp_just_synced', '1');
    }
    return ok;
  }

  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.setItem('hscorp_just_synced', '1');
  }
  return true;
}

export async function forceSync() {
  if (_syncTimeout) { clearTimeout(_syncTimeout); _syncTimeout = null; }
  const localData = getLatestLocalData();
  if (!localData) return { success: false, error: 'Sem dados para sincronizar' };

  if (supabase) {
    const ok = await performSync();
    return ok
      ? { success: true, timestamp: lastSyncTime }
      : { success: false, error: 'Falha no Supabase' };
  }
  syncStatus = 'success';
  return { success: true };
}

export function saveAll(data) {
  _localRevision++;
  data._lastModified = new Date().toISOString();
  data._instanceId = _instanceId;
  _data = data;
  safePersistLocal(data);
  syncToServer(data); // Sempre sincroniza com nuvem mesmo se localStorage falhar
}

let _data = null;

// ─── Supabase Realtime com Auto-Cura de Lost Update ──────
async function handleRealtimeUpdate() {
  // Não descarta o evento se estivermos salvando — marca pendente para processar no finally!
  if (_isSaving || _syncInFlight) {
    _realtimePending = true;
    return;
  }

  const remoteData = await loadFromSupabase();
  if (!remoteData) return;

  // Ignora se veio da nossa própria instância
  if (remoteData._instanceId === _instanceId) return;

  console.log('📡 Dados atualizados por outro usuário — fazendo merge');

  const localData = getLatestLocalData();
  const merged = deepMergeData(localData, remoteData);
  const remoteLostLocal = hasMissingRemoteRecords(merged, remoteData);

  _data = merged;
  safePersistLocal(merged);

  if (hasWindow()) {
    window.dispatchEvent(new CustomEvent('hscorp:data-updated', { detail: { source: 'remote' } }));
  }

  // AUTO-CURA: se dois computadores salvaram quase ao mesmo tempo e o outro sobrescreveu
  // um lançamento nosso no Supabase, re-enviamos o estado mesclado automaticamente!
  if (remoteLostLocal && _autoHealCount < 5) {
    _autoHealCount++;
    console.warn(`🛡️ Auto-cura (${_autoHealCount}/5): preservando registro local ausente no remoto e re-sincronizando...`);
    _localRevision++;
    syncToServer(merged, 300);
  }
}

function subscribeRealtime() {
  if (!supabase || _realtimeChannel) return;

  _realtimeChannel = supabase
    .channel('hscorp-realtime')
    .on('postgres_changes', {
      event: 'UPDATE',
      schema: 'public',
      table: 'app_state',
      filter: 'id=eq.1'
    }, () => {
      handleRealtimeUpdate();
    })
    .subscribe((status) => {
      console.log('📡 Realtime:', status);
    });
}

// ─── Inicialização ───────────────────────────────────────
export async function initStore() {
  bindBrowserListeners();
  const localData = getAll();

  // 1. OFFLINE-FIRST: Se já temos dados no localStorage, usamos imediatamente
  if (localData) {
    _data = sanitizeData(localData);
    migrateUsers(_data);
    _lastKnownRev = hasStorage() ? localStorage.getItem(STORE_REV_KEY) : null;
    console.log('⚡ initStore ultra-rápido: renderizando UI imediatamente com dados locais');

    // Busca atualizações do Supabase em background sem bloquear a UI
    if (supabase) {
      setTimeout(async () => {
        try {
          const justSynced = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('hscorp_just_synced');
          if (justSynced) {
            sessionStorage.removeItem('hscorp_just_synced');
            subscribeRealtime();
            return;
          }

          console.log('🔄 Buscando atualizações do Supabase em background...');
          const remoteData = await loadFromSupabase();

          if (remoteData) {
            if (remoteData._instanceId === _instanceId) {
              subscribeRealtime();
              return;
            }

            // SEMPRE usa o estado local MAIS ATUAL (nunca o snapshot antigo do t=0!)
            const freshLocal = getLatestLocalData();
            const merged = deepMergeData(freshLocal, remoteData);
            const remoteLostLocal = hasMissingRemoteRecords(merged, remoteData);

            _data = merged;
            safePersistLocal(merged);
            console.log('✅ Merge em background concluído (local + Supabase)');

            if (hasWindow()) {
              window.dispatchEvent(new CustomEvent('hscorp:data-updated', { detail: { source: 'init-sync' } }));
            }

            // Se o dispositivo tinha lançamentos locais offline que ainda não estavam no Supabase, envia!
            if (remoteLostLocal) {
              _localRevision++;
              syncToServer(merged, 400);
            }
          } else {
            syncToServer(getLatestLocalData());
          }
          subscribeRealtime();
        } catch (err) {
          console.error('Erro no fetch em background:', err);
          subscribeRealtime();
        }
      }, 0);
    }

    return _data;
  }

  // 2. FALLBACK: Primeiro acesso em PC novo — aguarda download do Supabase
  console.log('⏳ Nenhum dado local encontrado. Aguardando download do Supabase...');
  if (supabase) {
    const remoteData = await loadFromSupabase();
    if (remoteData) {
      _data = sanitizeData(remoteData);
      migrateUsers(_data);
      safePersistLocal(_data);
      console.log('✅ Dados iniciais carregados do Supabase');
      subscribeRealtime();
      return _data;
    }
  }

  // 3. FALLBACK FINAL: Estrutura inicial limpa (sem dados fictícios e sem auto-sync perigoso)
  console.log('⚠️ Nenhum dado encontrado. Inicializando estrutura segura...');
  _data = getEmptyInitialData();
  migrateUsers(_data);
  safePersistLocal(_data);
  subscribeRealtime();

  return _data;
}

// Garante que o array de dentistas esteja no formato de objeto {id, name, photo, type}
function normalizeDentists(data) {
  if (data && data.settings && Array.isArray(data.settings.dentists)) {
    data.settings.dentists = data.settings.dentists.map(d => {
      if (typeof d === 'string') {
        return { id: generateId(), name: d, photo: null, type: 'fixo', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      }
      if (!d || typeof d !== 'object') return null;
      if (!d.id) d.id = generateId();
      if (!d.type) d.type = 'fixo';
      return d;
    }).filter(Boolean);
  }
}

// ─── Migração de Usuários ────────────────────────────────
export function ensureDentistUsers(data) {
  if (!data) return;
  if (!data.settings) data.settings = {};
  if (!Array.isArray(data.settings.users)) data.settings.users = [];
  const dentists = data.settings.dentists || [];
  dentists.forEach(d => {
    const exists = data.settings.users.find(u => u.dentistId === d.id || u.name === d.name);
    if (!exists) {
      const now = new Date().toISOString();
      data.settings.users.push({
        id: generateId(), name: d.name, role: 'dentista', password: '123',
        permissions: ['portal'], dentistId: d.id,
        createdAt: now, updatedAt: now
      });
    }
  });
}

function migrateUsers(data) {
  if (!data) return;
  if (!data.settings) data.settings = {};
  if (!data.settings.users || data.settings.users.length === 0) {
    const allPerms = ['dashboard','atendimentos','pacientes','agenda','financeiro','estoque','relatorios','configuracoes','whatsapp','dentistas'];
    const recepPerms = ['dashboard','atendimentos','pacientes','agenda','estoque','configuracoes','whatsapp','dentistas'];
    const now = new Date().toISOString();
    data.settings.users = [
      { id: generateId(), name: 'Administrador', role: 'admin', password: '123', permissions: allPerms, dentistId: null, createdAt: now, updatedAt: now },
      { id: generateId(), name: 'Recepção', role: 'recepcao', password: '123', permissions: recepPerms, dentistId: null, createdAt: now, updatedAt: now }
    ];
  }
  ensureDentistUsers(data);
  if (!data.documents) data.documents = [];
  if (!data.inventoryNotifications) data.inventoryNotifications = [];
  if (!data.systemLogs) data.systemLogs = [];
  if (!data.cancelledAttendances) data.cancelledAttendances = [];
}

// ─── Helper Seguro de Upsert em Coleção ──────────────────
/**
 * Salva (insere ou atualiza) um item em uma coleção.
 * - NUNCA faz match por `undefined === undefined` (causa raiz de sobrescrita!).
 * - Sempre sincroniza com alterações de outras abas no disco antes de mutar.
 * - Sempre preserva `createdAt` original e atualiza `updatedAt`.
 */
function upsertInCollection(colGetter, item) {
  syncFromDiskIfChanged();
  const d = getData();
  const arr = colGetter(d);
  const now = new Date().toISOString();
  const clone = { ...item, updatedAt: now };

  const idx = isValidId(clone.id) ? arr.findIndex(x => x && x.id === clone.id) : -1;
  if (idx >= 0) {
    arr[idx] = { ...arr[idx], ...clone, createdAt: arr[idx].createdAt || clone.createdAt || now };
    saveAll(d);
    return arr[idx];
  } else {
    clone.id = isValidId(clone.id) ? clone.id : generateId();
    clone.createdAt = clone.createdAt || now;
    arr.push(clone);
    saveAll(d);
    return clone;
  }
}

// ─── Sessão de Login ─────────────────────────────────────
export function getLoggedUser() {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem('hscorp_logged_user');
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function setLoggedUser(user) {
  if (typeof sessionStorage === 'undefined') return;
  sessionStorage.setItem('hscorp_logged_user', JSON.stringify(user));
}

export function logoutUser() {
  if (typeof sessionStorage === 'undefined') return;
  sessionStorage.removeItem('hscorp_logged_user');
  sessionStorage.removeItem('dentist_portal_user');
}

export function getUsers() {
  return getData().settings?.users || [];
}

export function saveUser(user) {
  return upsertInCollection((d) => {
    if (!d.settings) d.settings = {};
    if (!Array.isArray(d.settings.users)) d.settings.users = [];
    return d.settings.users;
  }, user);
}

export function deleteUser(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.settings.users = (d.settings.users || []).filter(u => u.id !== id);
  saveAll(d);
}

export function getCurrentUser() {
  const logged = getLoggedUser();
  return logged ? logged.name : 'Administrador';
}
export function setCurrentUser(role) {
  if (hasStorage()) localStorage.setItem('hscorp_user', role);
}

export function getData() {
  syncFromDiskIfChanged();
  if (!_data) {
    _data = getEmptyInitialData();
    migrateUsers(_data);
  }
  return _data;
}

// ─── Rastreamento de Deleções (Tombstones) ───────────────
export function trackDeletion(data, id) {
  if (!isValidId(id)) return;
  if (!Array.isArray(data._deletions)) data._deletions = [];
  data._deletions.push({ id, deletedAt: new Date().toISOString() });
}

// ─── Log do Sistema ──────────────────────────────────────
export function addLog(action, entity, entityId, description) {
  syncFromDiskIfChanged();
  const d = getData();
  if (!Array.isArray(d.systemLogs)) d.systemLogs = [];
  const logged = getLoggedUser();
  const now = new Date().toISOString();
  d.systemLogs.push({
    id: generateId(),
    timestamp: now,
    createdAt: now,
    updatedAt: now,
    userId: logged?.id || 'system',
    userName: logged?.name || 'Sistema',
    action,
    entity,
    entityId: entityId || null,
    description
  });
  if (d.systemLogs.length > 1000) {
    d.systemLogs = d.systemLogs.slice(-1000);
  }
  saveAll(d);
}

export function getSystemLogs() {
  return getData().systemLogs || [];
}

// ─── Documentos do Paciente ──────────────────────────────
export function getDocuments(patientId) {
  return (getData().documents || []).filter(doc => doc.patientId === patientId);
}

export function saveDocument(doc) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.documents)) d.documents = [];
    return d.documents;
  }, doc);
}

export function deleteDocument(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.documents = (d.documents || []).filter(doc => doc.id !== id);
  saveAll(d);
}

// ─── Notificações de Estoque (Dentista → Recepção) ───────
export function getInventoryNotifications() {
  return getData().inventoryNotifications || [];
}

export function saveInventoryNotification(notif) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.inventoryNotifications)) d.inventoryNotifications = [];
    return d.inventoryNotifications;
  }, { status: 'pending', ...notif });
}

export function dismissInventoryNotification(id) {
  syncFromDiskIfChanged();
  const d = getData();
  const idx = (d.inventoryNotifications || []).findIndex(n => n.id === id);
  if (idx >= 0) {
    d.inventoryNotifications[idx] = {
      ...d.inventoryNotifications[idx],
      status: 'dismissed',
      updatedAt: new Date().toISOString()
    };
    saveAll(d);
  }
}

// ─── Pacientes ───────────────────────────────────────────
export function getPatients() { return getData().patients || []; }
export function getPatient(id) { return getPatients().find(p => p.id === id); }
export function savePatient(p) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.patients)) d.patients = [];
    return d.patients;
  }, p);
}
export function deletePatient(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.patients = (d.patients || []).filter(p => p.id !== id);
  saveAll(d);
}

// ─── Agendamentos ────────────────────────────────────────
export function getAppointments() { return getData().appointments || []; }
export function getAppointment(id) { return getAppointments().find(a => a.id === id); }
export function saveAppointment(a) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.appointments)) d.appointments = [];
    return d.appointments;
  }, a);
}
export function deleteAppointment(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.appointments = (d.appointments || []).filter(a => a.id !== id);
  saveAll(d);
}

export function completeAppointmentProcess(id, method = 'PIX') {
  syncFromDiskIfChanged();
  const appt = getAppointment(id);
  if (!appt || appt.status === 'completed') return false;

  saveAppointment({ ...appt, status: 'completed' });

  const value = Number(appt.value) || 0;
  const alreadyHasTx = getTransactions().some(t => t.sourceAppointmentId === id);

  if (value > 0 && !alreadyHasTx) {
    saveTransaction({
      type: 'income', date: localDateStr(),
      amount: value, description: appt.procedure,
      category: 'Procedimento', patientId: appt.patientId,
      patientName: appt.patientName, method: method || 'PIX', status: 'paid',
      sourceAppointmentId: id
    });
  }

  saveClinicalRecord({
    patientId: appt.patientId, date: new Date().toISOString(),
    procedure: appt.procedure, dentist: appt.dentist || 'Recepção',
    notes: 'Realizado e concluído pela agenda.', tooth: null
  });

  saveTreatment({
    patientId: appt.patientId, procedure: appt.procedure,
    totalSessions: 1, completedSessions: 1, value: value, paid: value,
    dentist: appt.dentist || 'Recepção', status: 'completed',
    startDate: new Date().toISOString(),
    durationSeconds: (appt.duration || 0) * 60
  });

  return true;
}

// ─── Transações Financeiras ──────────────────────────────
export function getTransactions() { return getData().transactions || []; }
export function saveTransaction(t) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.transactions)) d.transactions = [];
    return d.transactions;
  }, { ...t, amount: Number(t.amount) || 0 });
}
export function deleteTransaction(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.transactions = (d.transactions || []).filter(t => t.id !== id);
  saveAll(d);
}

// ─── Estoque ─────────────────────────────────────────────
export function getInventory() { return getData().inventory || []; }
export function saveInventoryItem(item) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.inventory)) d.inventory = [];
    return d.inventory;
  }, item);
}
export function deleteInventoryItem(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.inventory = (d.inventory || []).filter(i => i.id !== id);
  saveAll(d);
}

// ─── Atendimentos ────────────────────────────────────────
export function getAttendances() { return getData().attendances || []; }
export function saveAttendance(a) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.attendances)) d.attendances = [];
    return d.attendances;
  }, a);
}
export function deleteAttendance(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.attendances = (d.attendances || []).filter(a => a.id !== id);
  saveAll(d);
}

export function completeAttendanceProcess(id, durationSeconds = 0, method = 'PIX') {
  syncFromDiskIfChanged();
  const attendance = getAttendances().find(a => a.id === id);
  if (!attendance) return false;

  const value = Number(attendance.value) || 0;
  const alreadyHasTx = getTransactions().some(t => t.sourceAttendanceId === id);

  if (value > 0 && !alreadyHasTx) {
    saveTransaction({
      type: 'income', date: localDateStr(),
      amount: value, description: attendance.procedure,
      category: 'Procedimento', patientId: attendance.patientId,
      patientName: attendance.patientName, method: method || 'PIX', status: 'paid',
      sourceAttendanceId: id
    });
  }

  saveClinicalRecord({
    patientId: attendance.patientId, date: new Date().toISOString(),
    procedure: attendance.procedure, dentist: attendance.dentist || 'Recepção',
    notes: 'Realizado e concluído no atendimento.', tooth: null
  });

  saveTreatment({
    patientId: attendance.patientId, procedure: attendance.procedure,
    totalSessions: 1, completedSessions: 1, value: value, paid: value,
    dentist: attendance.dentist || 'Recepção', status: 'completed',
    startDate: new Date().toISOString(),
    durationSeconds: durationSeconds
  });

  deleteAttendance(id);
  return true;
}

// ─── Atendimentos Cancelados ─────────────────────────────
export function getCancelledAttendances() { return getData().cancelledAttendances || []; }
export function saveCancelledAttendance(ca) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.cancelledAttendances)) d.cancelledAttendances = [];
    return d.cancelledAttendances;
  }, { cancelledAt: new Date().toISOString(), ...ca });
}

// ─── Prontuário Clínico ──────────────────────────────────
export function getClinicalRecords(patientId) { return (getData().clinicalRecords || []).filter(r => r.patientId === patientId); }
export function saveClinicalRecord(r) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.clinicalRecords)) d.clinicalRecords = [];
    return d.clinicalRecords;
  }, r);
}

// ─── Fotos ───────────────────────────────────────────────
export function getPhotos(patientId) { return (getData().photos || []).filter(p => p.patientId === patientId); }
export function savePhoto(p) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.photos)) d.photos = [];
    return d.photos;
  }, p);
}
export function deletePhoto(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.photos = (d.photos || []).filter(p => p.id !== id);
  saveAll(d);
}

// ─── Odontograma ─────────────────────────────────────────
export function getOdontogram(patientId) { return (getData().odontograms || {})[patientId] || {}; }
export function saveOdontogram(patientId, data) {
  syncFromDiskIfChanged();
  const d = getData();
  if (!d.odontograms) d.odontograms = {};
  if (!d._odontogramUpdatedAt) d._odontogramUpdatedAt = {};
  d.odontograms[patientId] = data;
  d._odontogramUpdatedAt[patientId] = new Date().toISOString();
  saveAll(d);
}

// ─── Tratamentos ─────────────────────────────────────────
export function getTreatments(patientId) { return (getData().treatments || []).filter(t => t.patientId === patientId); }
export function saveTreatment(t) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.treatments)) d.treatments = [];
    return d.treatments;
  }, t);
}

// ─── Dados Iniciais Seguros (Sem mock para evitar contaminação) ──
function getEmptyInitialData() {
  const allPerms = ['dashboard','atendimentos','pacientes','agenda','financeiro','estoque','relatorios','configuracoes','whatsapp','dentistas'];
  const recepPerms = ['dashboard','atendimentos','pacientes','agenda','estoque','configuracoes','whatsapp','dentistas'];
  const now = new Date().toISOString();
  const defaultUsers = [
    { id: generateId(), name: 'Administrador', role: 'admin', password: '123', permissions: allPerms, dentistId: null, createdAt: now, updatedAt: now },
    { id: generateId(), name: 'Recepção', role: 'recepcao', password: '123', permissions: recepPerms, dentistId: null, createdAt: now, updatedAt: now }
  ];

  return {
    patients: [],
    appointments: [],
    transactions: [],
    inventory: [],
    clinicalRecords: [],
    treatments: [],
    photos: [],
    documents: [],
    odontograms: {},
    _odontogramUpdatedAt: {},
    attendances: [],
    cancelledAttendances: [],
    inventoryNotifications: [],
    systemLogs: [],
    _deletions: [],
    settings: {
      clinicName: 'HS Corp',
      dentists: [],
      users: defaultUsers
    }
  };
}

export function exportData() {
  const d = getData();
  const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hscorp_backup_${localDateStr()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importData(jsonStr) {
  try {
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== 'object') return false;
    const d = sanitizeData(parsed);
    migrateUsers(d);
    _data = d;
    saveAll(d);
    return true;
  } catch { return false; }
}

export function resetStore() {
  const emptyData = getEmptyInitialData();
  _data = emptyData;
  saveAll(emptyData);
}
