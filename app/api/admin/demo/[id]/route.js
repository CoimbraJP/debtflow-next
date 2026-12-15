import { NextResponse } from 'next/server';
import { connectDB }    from '@/lib/mongodb';
import { Tenant }       from '@/lib/models/Tenant';
import { Debt }         from '@/lib/models/Debt';
import { Activity }     from '@/lib/models/Activity';

// ── DADOS DE DEMONSTRAÇÃO (TEMPORÁRIO) ───────────────────────────────────
// POST   /api/admin/demo/[id] → cria clientes de exemplo no tenant (marcados demo:true)
// DELETE /api/admin/demo/[id] → apaga SOMENTE os dados demo:true desse tenant
// Dados reais nunca são tocados.

function masterOnly(request) {
  return request.headers.get('x-role') !== 'master'
    ? NextResponse.json({ error: 'Acesso negado' }, { status: 403 }) : null;
}

const r2 = v => Math.round(v * 100) / 100;
const iso = d => d.toISOString().slice(0, 10);
function addDays(base, n) { const d = new Date(base); d.setUTCDate(d.getUTCDate() + n); return d; }
// Mesmo dia do mês, N meses depois (dia limitado a 28 para não pular mês)
function addMonths(base, n) {
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + n, 1));
  d.setUTCDate(Math.min(base.getUTCDate(), 28));
  return d;
}

function buildScenarios(daily) {
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const todayStr = iso(today);
  // Juros de exemplo: modo diário → R$/dia; percentual → 10% a.m.
  const mode = daily
    ? fee => ({ interestMode: 'daily', dailyFee: fee, interestRate: 0 })
    : ()  => ({ interestMode: 'percent', interestRate: 10 });
  const lateInt = (value, fee, days) => daily ? r2(fee * days) : r2(value * 0.10);

  // Monta parcelas a partir do 1º vencimento; `paid` = { índice: { lateDays } }
  function plan({ first, n, value, paid = {}, entrada = 0, createdAt, fee }) {
    const list = [];
    if (entrada > 0) list.push({ number: 1, value: entrada, originalValue: entrada, dueDate: iso(createdAt), status: 'paid',
      isEntrada: true, penaltyApplied: true, dueSent: true, overdueSent: true, paidDate: iso(createdAt), paidAmount: entrada });
    for (let i = 0; i < n; i++) {
      const due = addMonths(first, i);
      const inst = { number: list.length + 1, value, originalValue: value, dueDate: iso(due), status: 'pending' };
      if (paid[i]) {
        const late = paid[i].lateDays || 0;
        const juros = late > 0 ? lateInt(value, fee, late) : 0;
        Object.assign(inst, { status: 'paid', paidDate: iso(addDays(due, late)), paidAmount: r2(value + juros),
          lateInterestPaid: juros, penaltyApplied: true, dueSent: true, overdueSent: true });
      }
      list.push(inst);
    }
    return list;
  }
  const statusOf = list => list.every(i => i.status === 'paid') ? 'paid'
    : list.some(i => i.status !== 'paid' && i.dueDate < todayStr) ? 'overdue' : 'pending';

  const s = [];

  // 1) EM DIA — pagou tudo certinho, próxima vence em 5 dias
  {
    const createdAt = addMonths(today, -3);
    const first = addMonths(addDays(today, 5), -2);
    const installmentList = plan({ first, n: 6, value: 1000, paid: { 0: {}, 1: {} }, createdAt, fee: 30 });
    s.push({ name: 'João Silva (DEMO — em dia)', phone: '', product: 'iPhone 15 Pro', total: 6000, cost: 4500,
      installments: 6, dueDay: first.getUTCDate(), createdAt, installmentList, ...mode(30) });
  }
  // 2) ATRASOU 1 DIA — 1ª parcela venceu ontem
  {
    const createdAt = addMonths(today, -1);
    const first = addDays(today, -1);
    const installmentList = plan({ first, n: 3, value: 1000, createdAt, fee: 20 });
    s.push({ name: 'Maria Souza (DEMO — 1 dia de atraso)', phone: '', product: 'Smart TV 65"', total: 3000, cost: 2200,
      installments: 3, dueDay: first.getUTCDate(), createdAt, installmentList, ...mode(20) });
  }
  // 3) ATRASOU VÁRIOS DIAS — com entrada, 1 paga, a seguinte vencida há 12 dias
  {
    const createdAt = addMonths(today, -2);
    const first = addMonths(addDays(today, -12), -1);
    const installmentList = plan({ first, n: 10, value: 1000, entrada: 2000, paid: { 0: {} }, createdAt, fee: 50 });
    s.push({ name: 'Pedro Santos (DEMO — 12 dias de atraso)', phone: '', product: 'Moto Honda CG 160', total: 12000, cost: 9000,
      entrada: 2000, installments: 10, dueDay: first.getUTCDate(), createdAt, installmentList, ...mode(50) });
  }
  // 4) Só modo diário: PAGOU SÓ O PRINCIPAL — mostra "já pago" + botão "Ignorar restante"
  if (daily) {
    const createdAt = addMonths(today, -1);
    const first = addDays(today, -6);
    const installmentList = plan({ first, n: 2, value: 500, createdAt, fee: 10 });
    installmentList[0].partialPaid = 500; // pagou R$500 de R$560 → restante segue somando
    s.push({ name: 'Carla Dias (DEMO — pagou só o principal)', phone: '', product: 'Celular Samsung A55', total: 1000, cost: 700,
      installments: 2, dueDay: first.getUTCDate(), createdAt, installmentList, ...mode(10) });
  }
  // 5) ANTIGA QUITADA — 8 meses atrás, uma parcela paga com atraso (juros = lucro extra)
  {
    const createdAt = addMonths(today, -8);
    const first = addMonths(createdAt, 1);
    const installmentList = plan({ first, n: 4, value: 1000, paid: { 0: {}, 1: { lateDays: 4 }, 2: {}, 3: {} }, createdAt, fee: 25 });
    s.push({ name: 'Ana Costa (DEMO — quitada)', phone: '', product: 'Notebook Dell i7', total: 4000, cost: 2800,
      installments: 4, dueDay: first.getUTCDate(), createdAt, installmentList, ...mode(25) });
  }
  // 6) ANTIGA EM ANDAMENTO — 6 meses atrás, 6 de 10 pagas (uma com atraso)
  {
    const createdAt = addMonths(today, -6);
    const first = addMonths(addDays(today, 8), -6);
    const installmentList = plan({ first, n: 10, value: 500, paid: { 0: {}, 1: {}, 2: { lateDays: 3 }, 3: {}, 4: {}, 5: {} }, createdAt, fee: 15 });
    s.push({ name: 'Lucas Oliveira (DEMO — antiga em andamento)', phone: '', product: 'Geladeira Brastemp', total: 5000, cost: 3500,
      installments: 10, dueDay: first.getUTCDate(), createdAt, installmentList, ...mode(15) });
  }

  return s.map(d => ({ ...d, status: statusOf(d.installmentList), demo: true, notes: 'Dados de demonstração' }));
}

async function findTenant(params) {
  await connectDB();
  const { id } = await params;
  return Tenant.findById(id);
}

export async function POST(request, { params }) {
  const deny = masterOnly(request); if (deny) return deny;
  const t = await findTenant(params);
  if (!t) return NextResponse.json({ error: 'Tenant não encontrado' }, { status: 404 });

  // Recria do zero (só os dados demo)
  await Debt.deleteMany({ tenant: t.tenant, demo: true });
  await Activity.deleteMany({ tenant: t.tenant, demo: true });

  const scenarios = buildScenarios(t.interestMode === 'daily').map(d => ({ ...d, tenant: t.tenant }));
  await Debt.insertMany(scenarios);
  await Activity.create({ tenant: t.tenant, demo: true, type: 'info',
    text: `🧪 Dados de demonstração criados: <strong>${scenarios.length} clientes</strong> de exemplo` });

  return NextResponse.json({ ok: true, created: scenarios.length });
}

export async function DELETE(request, { params }) {
  const deny = masterOnly(request); if (deny) return deny;
  const t = await findTenant(params);
  if (!t) return NextResponse.json({ error: 'Tenant não encontrado' }, { status: 404 });

  const d = await Debt.deleteMany({ tenant: t.tenant, demo: true });
  await Activity.deleteMany({ tenant: t.tenant, demo: true });
  return NextResponse.json({ ok: true, removed: d.deletedCount });
}
