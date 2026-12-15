import mongoose from 'mongoose';
import { Debt }     from '@/lib/models/Debt';
import { Activity } from '@/lib/models/Activity';
import { Settings } from '@/lib/models/Settings';

// ── Gera o backup completo de um tenant ─────────────────────────────────
// Formato compatível com o "Exportar JSON" de Configurações: { debts, activity, settings }
export async function buildBackup(tenant) {
  const [debts, activity, settings] = await Promise.all([
    Debt.find({ tenant }).sort({ createdAt: -1 }),
    Activity.find({ tenant }).sort({ createdAt: -1 }),
    Settings.findOne({ key: 'global', tenant }),
  ]);
  return {
    version:    1,
    tenant,
    exportedAt: new Date().toISOString(),
    debts:      debts.map(d => d.toJSON()),
    activity:   activity.map(a => a.toJSON()),
    settings:   settings ? settings.toJSON() : {},
  };
}

function toObjectId(id) {
  return id && mongoose.Types.ObjectId.isValid(id) ? new mongoose.Types.ObjectId(id) : new mongoose.Types.ObjectId();
}

// ── Restaura um backup, SUBSTITUINDO dívidas e atividades do tenant ──────
// Se a gravação falhar no meio, os dados anteriores são devolvidos (rollback).
export async function restoreBackup(tenant, data) {
  if (!data || !Array.isArray(data.debts)) throw new Error('Arquivo de backup inválido (sem lista de dívidas)');

  // Monta e valida as dívidas antes de apagar qualquer coisa
  const debtDocs = data.debts.map((d, i) => {
    const { id, _id, __v, ...rest } = d;
    const doc = new Debt({ ...rest, _id: toObjectId(id || _id), tenant });
    const err = doc.validateSync();
    if (err) throw new Error(`Dívida ${i + 1} (${d.name || 'sem nome'}) inválida: ${err.message}`);
    return doc.toObject();
  });

  const actDocs = (Array.isArray(data.activity) ? data.activity : []).map(a => {
    const { id, _id, __v, ts, ...rest } = a;
    const doc = new Activity({ ...rest, _id: toObjectId(id || _id), tenant, createdAt: rest.createdAt || ts });
    return doc.validateSync() ? null : doc.toObject();
  }).filter(Boolean);

  // Cópia de segurança do estado atual (para rollback)
  const [oldDebts, oldActs] = await Promise.all([
    Debt.collection.find({ tenant }).toArray(),
    Activity.collection.find({ tenant }).toArray(),
  ]);

  try {
    await Debt.collection.deleteMany({ tenant });
    await Activity.collection.deleteMany({ tenant });
    if (debtDocs.length) await Debt.collection.insertMany(debtDocs);
    if (actDocs.length)  await Activity.collection.insertMany(actDocs);
  } catch (err) {
    // Rollback
    await Debt.collection.deleteMany({ tenant });
    await Activity.collection.deleteMany({ tenant });
    if (oldDebts.length) await Debt.collection.insertMany(oldDebts);
    if (oldActs.length)  await Activity.collection.insertMany(oldActs);
    throw new Error('Falha ao restaurar, dados anteriores mantidos: ' + err.message);
  }

  // Configurações (WhatsApp, mensagens, juros padrão)
  if (data.settings && typeof data.settings === 'object') {
    const allowed = ['apiUrl', 'instance', 'apiKey', 'defaultInterest', 'msgTemplate', 'msgOverdue'];
    const update  = {};
    allowed.forEach(k => { if (data.settings[k] !== undefined) update[k] = data.settings[k]; });
    if (Object.keys(update).length) {
      await Settings.findOneAndUpdate({ key: 'global', tenant }, { $set: update }, { upsert: true });
    }
  }

  return { debts: debtDocs.length, activity: actDocs.length };
}
