import { generateId, localDateStr, toLocalDateKey, parseLocalDate, formatCurrency } from '../utils/helpers.js';
import { createClient } from '@supabase/supabase-js';

const STORE_KEY = 'hscorp_data';
const STORE_REV_KEY = 'hscorp_data_rev';
const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 dias para evitar ressurreição de itens deletados

export const DEFAULT_PROCEDURES = [
  { id: 'proc_avaliacao', name: 'Avaliação', defaultPrice: 100 },
  { id: 'proc_limpeza', name: 'Limpeza', defaultPrice: 200 },
  { id: 'proc_restauracao', name: 'Restauração', defaultPrice: 250 },
  { id: 'proc_extracao', name: 'Extração', defaultPrice: 300 },
  { id: 'proc_canal', name: 'Canal', defaultPrice: 950 },
  { id: 'proc_clareamento', name: 'Clareamento', defaultPrice: 800 },
  { id: 'proc_implante', name: 'Implante', defaultPrice: 2800 },
  { id: 'proc_ortodontia', name: 'Ortodontia', defaultPrice: 3500 },
  { id: 'proc_manutencao', name: 'Manutenção', defaultPrice: 180 },
  { id: 'proc_protese', name: 'Prótese', defaultPrice: 1600 },
  { id: 'proc_raiox', name: 'Raio-X', defaultPrice: 80 },
  { id: 'proc_harmonizacao', name: 'Harmonização', defaultPrice: 1200 },
  { id: 'proc_outro', name: 'Outro', defaultPrice: 0 },
];

// Configuração do Supabase
const supabaseUrl = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) || '';
const supabaseKey = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) || '';
const supabase = (supabaseUrl && supabaseKey) ? createClient(supabaseUrl, supabaseKey) : null;

export function isSupabaseConfigured() {
  return !!supabase;
}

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
    if (error && error.code !== 'PGRST116') throw error;
    return data?.data || null;
  } catch (err) {
    console.warn('Erro ao ler do Supabase:', err);
    return null;
  }
}

// ─── Coleções e Sanitização ──────────────────────────────
const COLLECTIONS = [
  'patients', 'appointments', 'transactions', 'inventory', 'attendances',
  'cancelledAttendances', 'clinicalRecords', 'treatments', 'photos',
  'documents', 'inventoryNotifications', 'systemLogs',
  'budgets', 'waitingList'
];

function sanitizeCollection(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Map();
  const result = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue;
    const item = { ...raw };
    if (!isValidId(item.id)) {
      item.id = generateId();
    } else if (seen.has(item.id)) {
      const prev = seen.get(item.id);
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
  if (Array.isArray(data.settings.proceduresCatalog)) {
    data.settings.proceduresCatalog = sanitizeCollection(data.settings.proceduresCatalog);
  }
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

  for (const raw of (Array.isArray(remoteArr) ? remoteArr : [])) {
    if (!raw || typeof raw !== 'object') continue;
    const item = isValidId(raw.id) ? raw : { ...raw, id: generateId() };
    if (!deletedIds.has(item.id)) {
      map.set(item.id, item);
    }
  }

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

  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
  merged._deletions = Array.from(deletionMap.values()).filter(d => {
    const t = new Date(d.deletedAt).getTime();
    return Number.isFinite(t) && t > cutoff;
  });

  const deletedIds = new Set(merged._deletions.map(d => d.id));

  for (const col of COLLECTIONS) {
    merged[col] = mergeCollections(local[col] || [], remote[col] || [], deletedIds);
  }

  if (merged.systemLogs.length > 1000) {
    merged.systemLogs.sort((a, b) => getRecordTimestamp(a) - getRecordTimestamp(b));
    merged.systemLogs = merged.systemLogs.slice(-1000);
  }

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
  if (local.settings?.proceduresCatalog || remote.settings?.proceduresCatalog) {
    merged.settings.proceduresCatalog = mergeCollections(
      local.settings?.proceduresCatalog || [],
      remote.settings?.proceduresCatalog || [],
      deletedIds
    );
  }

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
    if (col === 'systemLogs') continue;
    if (checkArrays(merged[col], remote[col])) return true;
  }
  if (checkArrays(merged.settings?.dentists, remote.settings?.dentists)) return true;
  if (checkArrays(merged.settings?.users, remote.settings?.users)) return true;

  const deletedIds = new Set((merged._deletions || []).map(d => d.id));
  if (deletedIds.size > 0) {
    for (const col of COLLECTIONS) {
      if (col === 'systemLogs') continue;
      if ((remote[col] || []).some(item => item && deletedIds.has(item.id))) return true;
    }
    if ((remote.settings?.dentists || []).some(item => item && deletedIds.has(item.id))) return true;
    if ((remote.settings?.users || []).some(item => item && deletedIds.has(item.id))) return true;
  }

  const mTs = merged._odontogramUpdatedAt || {};
  const rTs = remote._odontogramUpdatedAt || {};
  for (const pid of Object.keys(mTs)) {
    const mt = new Date(mTs[pid]).getTime();
    const rt = rTs[pid] ? new Date(rTs[pid]).getTime() : 0;
    if (mt > rt) return true;
  }

  return false;
}

// ─── Persistência Local Segura ───────────────────────────
function safePersistLocal(data) {
  if (!hasStorage() || !data) return true;
  const revToken = `${data._instanceId || _instanceId}:${data._lastModified || Date.now()}:${_localRevision}`;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
    localStorage.setItem(STORE_REV_KEY, revToken);
    _lastKnownRev = revToken;
    return true;
  } catch (err) {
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

// ─── Sincronização Multi-Aba ─────────────────────────────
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

  if (!_storageListenerBound) {
    _storageListenerBound = true;
    window.addEventListener('storage', (e) => {
      if (e.key !== STORE_KEY && e.key !== STORE_REV_KEY) return;
      const disk = getAll();
      if (!disk || disk._instanceId === _instanceId) return;
      _data = _data ? deepMergeData(_data, disk) : sanitizeData(disk);
      _lastKnownRev = localStorage.getItem(STORE_REV_KEY);
      window.dispatchEvent(new CustomEvent('hscorp:data-updated', { detail: { source: 'tab' } }));
    });
  }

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

// ─── Motor de Sincronização Serializado ──────────────────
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
    const remoteData = await loadFromSupabase();
    const snapshotRev = _localRevision;
    const localData = getLatestLocalData();
    if (!localData) return false;

    const merged = remoteData ? deepMergeData(localData, remoteData) : sanitizeData(localData);
    merged._instanceId = _instanceId;
    merged._lastModified = new Date().toISOString();

    const ok = await syncToSupabase(merged);
    if (ok) {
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
        _syncQueued = true;
      }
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
    _syncQueued = true;
    return;
  }
  if (_syncTimeout) clearTimeout(_syncTimeout);
  _syncTimeout = setTimeout(() => {
    _syncTimeout = null;
    performSync();
  }, delayMs);
}

export async function flushSync() {
  if (_syncTimeout) { clearTimeout(_syncTimeout); _syncTimeout = null; }
  const localData = getLatestLocalData();
  if (!localData) return false;

  if (supabase) {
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
  syncToServer(data);
}

let _data = null;

// ─── Supabase Realtime com Auto-Cura ─────────────────────
async function handleRealtimeUpdate() {
  if (_isSaving || _syncInFlight) {
    _realtimePending = true;
    return;
  }

  const remoteData = await loadFromSupabase();
  if (!remoteData || remoteData._instanceId === _instanceId) return;

  const localData = getLatestLocalData();
  const merged = deepMergeData(localData, remoteData);
  const remoteLostLocal = hasMissingRemoteRecords(merged, remoteData);

  _data = merged;
  safePersistLocal(merged);

  if (hasWindow()) {
    window.dispatchEvent(new CustomEvent('hscorp:data-updated', { detail: { source: 'remote' } }));
  }

  if (remoteLostLocal && _autoHealCount < 5) {
    _autoHealCount++;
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
    .subscribe();
}

// ─── Inicialização ───────────────────────────────────────
export async function initStore() {
  bindBrowserListeners();
  const localData = getAll();

  if (localData) {
    _data = sanitizeData(localData);
    migrateUsers(_data);
    _lastKnownRev = hasStorage() ? localStorage.getItem(STORE_REV_KEY) : null;

    if (supabase) {
      setTimeout(async () => {
        try {
          const justSynced = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('hscorp_just_synced');
          if (justSynced) {
            sessionStorage.removeItem('hscorp_just_synced');
            subscribeRealtime();
            return;
          }

          const remoteData = await loadFromSupabase();
          if (remoteData) {
            if (remoteData._instanceId === _instanceId) {
              subscribeRealtime();
              return;
            }
            const freshLocal = getLatestLocalData();
            const merged = deepMergeData(freshLocal, remoteData);
            const remoteLostLocal = hasMissingRemoteRecords(merged, remoteData);

            _data = merged;
            safePersistLocal(merged);

            if (hasWindow()) {
              window.dispatchEvent(new CustomEvent('hscorp:data-updated', { detail: { source: 'init-sync' } }));
            }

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

  if (supabase) {
    const remoteData = await loadFromSupabase();
    if (remoteData) {
      _data = sanitizeData(remoteData);
      migrateUsers(_data);
      safePersistLocal(_data);
      subscribeRealtime();
      return _data;
    }
  }

  _data = getEmptyInitialData();
  migrateUsers(_data);
  safePersistLocal(_data);
  subscribeRealtime();
  return _data;
}

function normalizeDentists(data) {
  if (data && data.settings && Array.isArray(data.settings.dentists)) {
    data.settings.dentists = data.settings.dentists.map(d => {
      if (typeof d === 'string') {
        const now = new Date().toISOString();
        return { id: generateId(), name: d, photo: null, type: 'fixo', cro: '', specialty: '', commissionRate: 0, createdAt: now, updatedAt: now };
      }
      if (!d || typeof d !== 'object') return null;
      if (!d.id) d.id = generateId();
      if (!d.type) d.type = 'fixo';
      if (d.commissionRate == null) d.commissionRate = 0;
      if (d.cro == null) d.cro = '';
      if (d.specialty == null) d.specialty = '';
      return d;
    }).filter(Boolean);
  }
}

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
  for (const col of COLLECTIONS) {
    if (!Array.isArray(data[col])) data[col] = [];
  }
}

// ─── Log Interno Atômico (sem disparar saveAll duplicado) ─
function appendLogInternal(d, action, entity, entityId, description) {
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
}

function recalculateTreatmentPaid(d, treatmentId) {
  if (!isValidId(treatmentId) || !Array.isArray(d.treatments)) return;
  const idx = d.treatments.findIndex(t => t && t.id === treatmentId);
  if (idx < 0) return;
  const paidSum = (d.transactions || [])
    .filter(tx => tx && tx.treatmentId === treatmentId && tx.type === 'income' && tx.status === 'paid')
    .reduce((s, tx) => s + (Number(tx.amount) || 0), 0);
  d.treatments[idx] = {
    ...d.treatments[idx],
    paid: Math.round(paidSum * 100) / 100,
    updatedAt: new Date().toISOString()
  };
}

// ─── Helper Seguro de Upsert em Coleção ──────────────────
function upsertInCollection(colGetter, item, postMutate = null) {
  syncFromDiskIfChanged();
  const d = getData();
  const arr = colGetter(d);
  const now = new Date().toISOString();
  const clone = { ...item, updatedAt: now };

  const idx = isValidId(clone.id) ? arr.findIndex(x => x && x.id === clone.id) : -1;
  let saved;
  const isEdit = idx >= 0;
  const previous = isEdit ? { ...arr[idx] } : null;

  if (isEdit) {
    saved = { ...arr[idx], ...clone, createdAt: arr[idx].createdAt || clone.createdAt || now };
    arr[idx] = saved;
  } else {
    clone.id = isValidId(clone.id) ? clone.id : generateId();
    clone.createdAt = clone.createdAt || now;
    saved = clone;
    arr.push(saved);
  }

  if (typeof postMutate === 'function') {
    postMutate(d, saved, isEdit, previous);
  }

  saveAll(d);
  return saved;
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

// ─── Configurações da Clínica & Catálogo de Procedimentos ─
export function getClinicInfo() {
  const s = getData().settings || {};
  return {
    clinicName: s.clinicName || 'HS Corp',
    cnpj: s.clinicInfo?.cnpj || '',
    cro: s.clinicInfo?.cro || '',
    phone: s.clinicInfo?.phone || '',
    address: s.clinicInfo?.address || ''
  };
}

export function getProceduresCatalog() {
  const catalog = getData().settings?.proceduresCatalog;
  if (Array.isArray(catalog) && catalog.length > 0) return catalog;
  return DEFAULT_PROCEDURES.map(p => ({ ...p }));
}

export function saveProceduresCatalog(list) {
  syncFromDiskIfChanged();
  const d = getData();
  if (!d.settings) d.settings = {};
  const now = new Date().toISOString();
  d.settings.proceduresCatalog = (list || []).map(p => ({
    id: isValidId(p.id) ? p.id : generateId(),
    name: String(p.name || '').trim(),
    defaultPrice: Math.max(0, Number(p.defaultPrice) || 0),
    createdAt: p.createdAt || now,
    updatedAt: now
  })).filter(p => p.name);
  appendLogInternal(d, 'update', 'settings', null, `Tabela de procedimentos atualizada (${d.settings.proceduresCatalog.length} itens)`);
  saveAll(d);
  return d.settings.proceduresCatalog;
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
  appendLogInternal(d, action, entity, entityId, description);
  saveAll(d);
}

export function getSystemLogs() {
  return getData().systemLogs || [];
}

// ─── Diagnóstico de Armazenamento ────────────────────────
export function getStorageDiagnostics() {
  const d = getData();
  const fullJson = JSON.stringify(d);
  const totalBytes = fullJson.length * 2; // UTF-16 aproximado do localStorage
  const limitBytes = 5 * 1024 * 1024;
  const pct = Math.min(100, Math.round((totalBytes / limitBytes) * 1000) / 10);

  const sizeKB = (val) => Math.round((JSON.stringify(val || []).length * 2 / 1024) * 10) / 10;

  return {
    totalKB: Math.round((totalBytes / 1024) * 10) / 10,
    limitKB: Math.round(limitBytes / 1024),
    percentUsed: pct,
    supabaseEnabled: !!supabase,
    lastBackupAt: d.settings?.lastBackupAt || null,
    breakdown: [
      { label: 'Fotos Clínicas', count: (d.photos || []).length, kb: sizeKB(d.photos) },
      { label: 'Documentos / PDFs', count: (d.documents || []).length, kb: sizeKB(d.documents) },
      { label: 'Transações Financeiras', count: (d.transactions || []).length, kb: sizeKB(d.transactions) },
      { label: 'Pacientes', count: (d.patients || []).length, kb: sizeKB(d.patients) },
      { label: 'Consultas / Agenda', count: (d.appointments || []).length, kb: sizeKB(d.appointments) },
      { label: 'Tratamentos & Orçamentos', count: (d.treatments || []).length + (d.budgets || []).length, kb: Math.round((sizeKB(d.treatments) + sizeKB(d.budgets)) * 10) / 10 },
      { label: 'Prontuário & Odontogramas', count: (d.clinicalRecords || []).length + Object.keys(d.odontograms || {}).length, kb: Math.round((sizeKB(d.clinicalRecords) + sizeKB(d.odontograms)) * 10) / 10 },
      { label: 'Logs do Sistema', count: (d.systemLogs || []).length, kb: sizeKB(d.systemLogs) }
    ].sort((a, b) => b.kb - a.kb)
  };
}

// ─── Documentos do Paciente ──────────────────────────────
export function getDocuments(patientId) {
  return (getData().documents || []).filter(doc => doc.patientId === patientId);
}

export function saveDocument(doc) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.documents)) d.documents = [];
    return d.documents;
  }, doc, (d, saved, isEdit) => {
    appendLogInternal(d, isEdit ? 'update' : 'create', 'document', saved.id, `${isEdit ? 'Atualizou' : 'Adicionou'} documento: ${saved.type || 'Doc'} (${saved.name || ''})`);
  });
}

export function deleteDocument(id) {
  syncFromDiskIfChanged();
  const d = getData();
  const existing = (d.documents || []).find(doc => doc.id === id);
  trackDeletion(d, id);
  d.documents = (d.documents || []).filter(doc => doc.id !== id);
  appendLogInternal(d, 'delete', 'document', id, `Excluiu documento: ${existing?.name || id}`);
  saveAll(d);
}

// ─── Notificações de Estoque ─────────────────────────────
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

// ─── Pacientes & Recall ──────────────────────────────────
export function getPatients() { return getData().patients || []; }
export function getPatient(id) { return getPatients().find(p => p.id === id); }

export function savePatient(p) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.patients)) d.patients = [];
    return d.patients;
  }, p, (d, saved, isEdit) => {
    appendLogInternal(d, isEdit ? 'update' : 'create', 'patient', saved.id, `${isEdit ? 'Atualizou' : 'Cadastrou'} paciente: ${saved.name}`);
  });
}

export function getPatientLinksSummary(patientId) {
  const d = getData();
  const appointments = (d.appointments || []).filter(x => x.patientId === patientId).length;
  const treatments = (d.treatments || []).filter(x => x.patientId === patientId).length;
  const transactions = (d.transactions || []).filter(x => x.patientId === patientId).length;
  const clinicalRecords = (d.clinicalRecords || []).filter(x => x.patientId === patientId).length;
  const photos = (d.photos || []).filter(x => x.patientId === patientId).length;
  const documents = (d.documents || []).filter(x => x.patientId === patientId).length;
  const budgets = (d.budgets || []).filter(x => x.patientId === patientId).length;
  const total = appointments + treatments + transactions + clinicalRecords + photos + documents + budgets;
  return { appointments, treatments, transactions, clinicalRecords, photos, documents, budgets, total };
}

export function deletePatient(id) {
  syncFromDiskIfChanged();
  const d = getData();
  const existing = (d.patients || []).find(p => p.id === id);
  trackDeletion(d, id);
  d.patients = (d.patients || []).filter(p => p.id !== id);
  appendLogInternal(d, 'delete', 'patient', id, `Excluiu paciente: ${existing?.name || id}`);
  saveAll(d);
}

/**
 * Retorna pacientes ativos sem visita concluída há mais de `daysThreshold` dias (padrão 180 = 6 meses).
 */
export function getRecallPatients(daysThreshold = 180, now = new Date()) {
  const d = getData();
  const patients = (d.patients || []).filter(p => p.status === 'active');
  const appointments = d.appointments || [];
  const records = d.clinicalRecords || [];
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const recallList = [];

  for (const p of patients) {
    // Se já tem uma consulta futura marcada (não cancelada), não precisa de recall
    const todayKey = localDateStr(now);
    const hasUpcoming = appointments.some(a =>
      a.patientId === p.id && a.status !== 'cancelled' && a.status !== 'completed' && toLocalDateKey(a.date) >= todayKey
    );
    if (hasUpcoming) continue;

    let lastMs = 0;
    let lastDateKey = '';

    for (const a of appointments) {
      if (a.patientId === p.id && a.status === 'completed') {
        const key = toLocalDateKey(a.date);
        const dt = parseLocalDate(key);
        if (dt && dt.getTime() > lastMs) { lastMs = dt.getTime(); lastDateKey = key; }
      }
    }
    for (const r of records) {
      if (r.patientId === p.id) {
        const key = toLocalDateKey(r.date || r.createdAt);
        const dt = parseLocalDate(key);
        if (dt && dt.getTime() > lastMs) { lastMs = dt.getTime(); lastDateKey = key; }
      }
    }

    if (!lastMs && p.createdAt) {
      const key = toLocalDateKey(p.createdAt);
      const dt = parseLocalDate(key);
      if (dt) { lastMs = dt.getTime(); lastDateKey = key; }
    }

    if (!lastMs) continue;
    const daysSince = Math.floor((todayMs - lastMs) / 86400000);
    if (daysSince >= daysThreshold) {
      recallList.push({ patient: p, lastVisitDate: lastDateKey, daysSince });
    }
  }

  return recallList.sort((a, b) => b.daysSince - a.daysSince);
}

// ─── Agendamentos ────────────────────────────────────────
export function getAppointments() { return getData().appointments || []; }
export function getAppointment(id) { return getAppointments().find(a => a.id === id); }

export function saveAppointment(a) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.appointments)) d.appointments = [];
    return d.appointments;
  }, a, (d, saved, isEdit, prev) => {
    const action = (isEdit && saved.status === 'cancelled' && prev?.status !== 'cancelled') ? 'cancel'
      : isEdit ? 'update' : 'create';
    const desc = action === 'cancel'
      ? `Cancelou consulta de ${saved.patientName} (${saved.date} ${saved.time})${saved.cancelReason ? ' — ' + saved.cancelReason : ''}`
      : `${isEdit ? 'Atualizou' : 'Agendou'} consulta de ${saved.patientName} (${saved.procedure} · ${saved.date} ${saved.time})`;
    appendLogInternal(d, action, 'appointment', saved.id, desc);
  });
}

export function deleteAppointment(id) {
  syncFromDiskIfChanged();
  const d = getData();
  const existing = (d.appointments || []).find(a => a.id === id);
  trackDeletion(d, id);
  d.appointments = (d.appointments || []).filter(a => a.id !== id);
  appendLogInternal(d, 'delete', 'appointment', id, `Excluiu consulta de ${existing?.patientName || id} (${existing?.date || ''} ${existing?.time || ''})`);
  saveAll(d);
}

export function completeAppointmentProcess(id, method = 'PIX') {
  syncFromDiskIfChanged();
  const appt = getAppointment(id);
  if (!appt || appt.status === 'completed') return false;

  saveAppointment({ ...appt, status: 'completed' });

  const value = Number(appt.value) || 0;
  const alreadyHasTx = getTransactions().some(t => t.sourceAppointmentId === id);

  const createdTreatment = saveTreatment({
    patientId: appt.patientId, procedure: appt.procedure,
    totalSessions: 1, completedSessions: 1, value: value, paid: value,
    dentist: appt.dentist || 'Recepção', status: 'completed',
    startDate: new Date().toISOString(),
    durationSeconds: (appt.duration || 0) * 60
  });

  if (value > 0 && !alreadyHasTx) {
    saveTransaction({
      type: 'income', date: localDateStr(),
      amount: value, description: appt.procedure,
      category: 'Procedimento', patientId: appt.patientId,
      patientName: appt.patientName, dentist: appt.dentist || 'Recepção',
      method: method || 'PIX', status: 'paid',
      treatmentId: createdTreatment.id,
      sourceAppointmentId: id
    });
  }

  saveClinicalRecord({
    patientId: appt.patientId, date: new Date().toISOString(),
    procedure: appt.procedure, dentist: appt.dentist || 'Recepção',
    notes: 'Realizado e concluído pela agenda.', tooth: null
  });

  return true;
}

// ─── Lista de Espera da Agenda ───────────────────────────
export function getWaitingList() { return getData().waitingList || []; }

export function saveWaitingListItem(item) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.waitingList)) d.waitingList = [];
    return d.waitingList;
  }, { status: 'waiting', ...item });
}

export function deleteWaitingListItem(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.waitingList = (d.waitingList || []).filter(w => w.id !== id);
  saveAll(d);
}

// ─── Transações Financeiras ──────────────────────────────
export function getTransactions() { return getData().transactions || []; }

export function saveTransaction(t, opts = {}) {
  const normalized = {
    ...t,
    amount: Math.round((Number(t.amount) || 0) * 100) / 100
  };
  if (normalized.status === 'paid' && !normalized.paidAt) {
    normalized.paidAt = new Date().toISOString();
  }

  return upsertInCollection((d) => {
    if (!Array.isArray(d.transactions)) d.transactions = [];
    return d.transactions;
  }, normalized, (d, saved, isEdit, prev) => {
    if (prev?.treatmentId && prev.treatmentId !== saved.treatmentId) {
      recalculateTreatmentPaid(d, prev.treatmentId);
    }
    if (saved.treatmentId) {
      recalculateTreatmentPaid(d, saved.treatmentId);
    }
    if (!opts.silentLog) {
      const confirmedNow = isEdit && prev?.status !== 'paid' && saved.status === 'paid';
      const action = confirmedNow ? 'complete' : isEdit ? 'update' : 'create';
      const typeLabel = saved.type === 'income' ? 'Receita' : 'Despesa';
      const desc = confirmedNow
        ? `Confirmou pagamento (${typeLabel}): ${saved.description} — ${formatCurrency(saved.amount)} (${saved.method || '-'})`
        : `${isEdit ? 'Editou' : 'Lançou'} ${typeLabel}: ${saved.description} — ${formatCurrency(saved.amount)} (${saved.method || '-'}, ${saved.status === 'paid' ? 'Pago' : 'Pendente'})${saved.patientName ? ' · ' + saved.patientName : ''}`;
      appendLogInternal(d, action, 'transaction', saved.id, desc);
    }
  });
}

/**
 * Grava um lote de transações (ex.: parcelamento ou pagamento misto/split) atomicamente.
 */
export function saveTransactionBatch(txList, logSummary = '') {
  if (!Array.isArray(txList) || txList.length === 0) return [];
  syncFromDiskIfChanged();
  const d = getData();
  if (!Array.isArray(d.transactions)) d.transactions = [];
  const now = new Date().toISOString();
  const created = [];
  const affectedTreatments = new Set();

  for (const item of txList) {
    const saved = {
      ...item,
      id: isValidId(item.id) ? item.id : generateId(),
      amount: Math.round((Number(item.amount) || 0) * 100) / 100,
      paidAt: item.status === 'paid' ? (item.paidAt || now) : null,
      createdAt: item.createdAt || now,
      updatedAt: now
    };
    d.transactions.push(saved);
    created.push(saved);
    if (saved.treatmentId) affectedTreatments.add(saved.treatmentId);
  }

  for (const tid of affectedTreatments) {
    recalculateTreatmentPaid(d, tid);
  }

  const total = created.reduce((s, x) => s + x.amount, 0);
  appendLogInternal(
    d, 'create', 'transaction', created[0].id,
    logSummary || `Lançou lote de ${created.length} transações — Total ${formatCurrency(total)}`
  );

  saveAll(d);
  return created;
}

export function deleteTransaction(id) {
  syncFromDiskIfChanged();
  const d = getData();
  const existing = (d.transactions || []).find(t => t.id === id);
  trackDeletion(d, id);
  d.transactions = (d.transactions || []).filter(t => t.id !== id);
  if (existing?.treatmentId) {
    recalculateTreatmentPaid(d, existing.treatmentId);
  }
  if (existing) {
    const typeLabel = existing.type === 'income' ? 'Receita' : 'Despesa';
    appendLogInternal(
      d, 'delete', 'transaction', id,
      `Excluiu ${typeLabel}: ${existing.description} — ${formatCurrency(existing.amount)} (${existing.method || '-'})${existing.patientName ? ' · ' + existing.patientName : ''}`
    );
  }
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
  const existing = (d.inventory || []).find(i => i.id === id);
  trackDeletion(d, id);
  d.inventory = (d.inventory || []).filter(i => i.id !== id);
  appendLogInternal(d, 'delete', 'inventory', id, `Excluiu item de estoque: ${existing?.name || id}`);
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

  const createdTreatment = saveTreatment({
    patientId: attendance.patientId, procedure: attendance.procedure,
    totalSessions: 1, completedSessions: 1, value: value, paid: value,
    dentist: attendance.dentist || 'Recepção', status: 'completed',
    startDate: new Date().toISOString(),
    durationSeconds: durationSeconds
  });

  if (value > 0 && !alreadyHasTx) {
    saveTransaction({
      type: 'income', date: localDateStr(),
      amount: value, description: attendance.procedure,
      category: 'Procedimento', patientId: attendance.patientId,
      patientName: attendance.patientName, dentist: attendance.dentist || 'Recepção',
      method: method || 'PIX', status: 'paid',
      treatmentId: createdTreatment.id,
      sourceAttendanceId: id
    });
  }

  saveClinicalRecord({
    patientId: attendance.patientId, date: new Date().toISOString(),
    procedure: attendance.procedure, dentist: attendance.dentist || 'Recepção',
    notes: 'Realizado e concluído no atendimento.', tooth: null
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
  }, { cancelledAt: new Date().toISOString(), ...ca }, (d, saved) => {
    appendLogInternal(d, 'cancel', 'attendance', saved.id, `Cancelou atendimento de ${saved.patientName} (${saved.procedure}): ${saved.reason || ''}`);
  });
}

// ─── Prontuário Clínico ──────────────────────────────────
export function getClinicalRecords(patientId) { return (getData().clinicalRecords || []).filter(r => r.patientId === patientId); }
export function saveClinicalRecord(r) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.clinicalRecords)) d.clinicalRecords = [];
    return d.clinicalRecords;
  }, r);
}
export function deleteClinicalRecord(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.clinicalRecords = (d.clinicalRecords || []).filter(r => r.id !== id);
  appendLogInternal(d, 'delete', 'clinicalRecord', id, 'Excluiu registro clínico do prontuário');
  saveAll(d);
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
export function getTreatments(patientId) {
  const all = getData().treatments || [];
  return patientId ? all.filter(t => t.patientId === patientId) : all;
}
export function saveTreatment(t) {
  return upsertInCollection((d) => {
    if (!Array.isArray(d.treatments)) d.treatments = [];
    return d.treatments;
  }, t);
}
export function deleteTreatment(id) {
  syncFromDiskIfChanged();
  const d = getData();
  const existing = (d.treatments || []).find(t => t.id === id);
  trackDeletion(d, id);
  d.treatments = (d.treatments || []).filter(t => t.id !== id);
  appendLogInternal(d, 'delete', 'treatment', id, `Excluiu tratamento: ${existing?.procedure || id}`);
  saveAll(d);
}

// ─── Orçamentos / Planos de Tratamento ───────────────────
export function getBudgets(patientId) {
  const all = getData().budgets || [];
  return patientId ? all.filter(b => b.patientId === patientId) : all;
}
export function saveBudget(b) {
  const items = Array.isArray(b.items) ? b.items : [];
  const subtotal = items.reduce((s, it) => s + (Number(it.qty || 1) * Number(it.unitPrice || 0)), 0);
  const discount = Math.max(0, Number(b.discount) || 0);
  const total = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
  return upsertInCollection((d) => {
    if (!Array.isArray(d.budgets)) d.budgets = [];
    return d.budgets;
  }, { status: 'draft', ...b, items, subtotal, discount, total }, (d, saved, isEdit) => {
    appendLogInternal(d, isEdit ? 'update' : 'create', 'budget', saved.id, `${isEdit ? 'Atualizou' : 'Criou'} orçamento para ${saved.patientName || 'Paciente'} — ${formatCurrency(saved.total)}`);
  });
}
export function deleteBudget(id) {
  syncFromDiskIfChanged();
  const d = getData();
  trackDeletion(d, id);
  d.budgets = (d.budgets || []).filter(b => b.id !== id);
  appendLogInternal(d, 'delete', 'budget', id, 'Excluiu orçamento');
  saveAll(d);
}

/**
 * Aprova um orçamento: cria o Tratamento e gera automaticamente as parcelas no Financeiro.
 */
export function approveBudget(budgetId, { method = 'PIX', installments = 1, firstPaid = true, startDate = localDateStr() } = {}) {
  syncFromDiskIfChanged();
  const d = getData();
  const bIdx = (d.budgets || []).findIndex(b => b.id === budgetId);
  if (bIdx < 0) return null;
  const budget = d.budgets[bIdx];
  if (budget.status === 'approved') return null;

  const now = new Date().toISOString();
  const total = Number(budget.total) || 0;
  const numInstallments = Math.max(1, Math.min(24, parseInt(installments, 10) || 1));
  const summaryProc = (budget.items || []).map(it => it.tooth ? `${it.procedure} (D${it.tooth})` : it.procedure).join(' + ') || 'Plano de Tratamento';
  const totalSessions = Math.max(1, (budget.items || []).reduce((s, it) => s + Math.max(1, Number(it.qty) || 1), 0));

  // 1. Cria tratamento vinculado
  const treatment = {
    id: generateId(),
    patientId: budget.patientId,
    procedure: summaryProc,
    totalSessions,
    completedSessions: 0,
    value: total,
    paid: 0,
    dentist: budget.dentist || 'Recepção',
    status: 'in_progress',
    budgetId: budget.id,
    startDate: now,
    createdAt: now,
    updatedAt: now
  };
  if (!Array.isArray(d.treatments)) d.treatments = [];
  d.treatments.push(treatment);

  // 2. Gera parcelas no Financeiro vinculadas ao treatmentId
  const baseDate = parseLocalDate(startDate) || new Date();
  const groupId = generateId();
  const perInstallment = Math.floor((total / numInstallments) * 100) / 100;
  const remainder = Math.round((total - perInstallment * numInstallments) * 100) / 100;
  if (!Array.isArray(d.transactions)) d.transactions = [];

  for (let i = 0; i < numInstallments; i++) {
    const due = new Date(baseDate.getFullYear(), baseDate.getMonth() + i, baseDate.getDate());
    const amt = i === 0 ? Math.round((perInstallment + remainder) * 100) / 100 : perInstallment;
    const isPaid = i === 0 && firstPaid;
    d.transactions.push({
      id: generateId(),
      type: 'income',
      date: localDateStr(due),
      amount: amt,
      description: numInstallments > 1 ? `${summaryProc} (${i + 1}/${numInstallments})` : summaryProc,
      category: 'Procedimento',
      method: method || budget.method || 'PIX',
      patientId: budget.patientId,
      patientName: budget.patientName,
      dentist: budget.dentist || 'Recepção',
      treatmentId: treatment.id,
      budgetId: budget.id,
      installmentGroupId: groupId,
      installmentNumber: i + 1,
      installmentTotal: numInstallments,
      status: isPaid ? 'paid' : 'pending',
      paidAt: isPaid ? now : null,
      createdAt: now,
      updatedAt: now
    });
  }

  recalculateTreatmentPaid(d, treatment.id);

  // 3. Atualiza status do orçamento
  d.budgets[bIdx] = {
    ...budget,
    status: 'approved',
    method,
    installments: numInstallments,
    treatmentId: treatment.id,
    approvedAt: now,
    updatedAt: now
  };

  appendLogInternal(
    d, 'complete', 'budget', budget.id,
    `Aprovou orçamento de ${budget.patientName} (${formatCurrency(total)}, ${numInstallments}x ${method}) -> gerou tratamento e financeiro`
  );

  saveAll(d);
  return { budget: d.budgets[bIdx], treatment };
}

// ─── Dados Iniciais Seguros ──────────────────────────────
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
    budgets: [],
    waitingList: [],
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
      clinicInfo: { cnpj: '', cro: '', phone: '', address: '' },
      dentists: [],
      users: defaultUsers,
      proceduresCatalog: DEFAULT_PROCEDURES.map(p => ({ ...p }))
    }
  };
}

export function exportData() {
  const d = getData();
  if (!d.settings) d.settings = {};
  d.settings.lastBackupAt = new Date().toISOString();
  saveAll(d);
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
