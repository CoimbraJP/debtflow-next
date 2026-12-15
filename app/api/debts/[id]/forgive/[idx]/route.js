import { NextResponse } from 'next/server';
import { connectDB }    from '@/lib/mongodb';
import { Debt }         from '@/lib/models/Debt';
import { Activity }     from '@/lib/models/Activity';

const BRL = v => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 });

// POST /api/debts/:id/forgive/:idx — Modo juros por dia: ignora o restante e quita a parcela
// com o que já foi pago (o restante some de tudo).
export async function POST(request, { params }) {
  await connectDB();
  const tenant      = request.headers.get('x-tenant') || 'default';
  const { id, idx } = await params;

  const debt = await Debt.findOne({ _id: id, tenant });
  if (!debt) return NextResponse.json({ error: 'Dívida não encontrada' }, { status: 404 });
  if (debt.interestMode !== 'daily') return NextResponse.json({ error: 'Disponível só no modo juros por dia' }, { status: 400 });

  const inst = debt.installmentList[parseInt(idx)];
  if (!inst) return NextResponse.json({ error: 'Parcela não encontrada' }, { status: 404 });
  if (['paid', 'partial', 'skipped'].includes(inst.status)) return NextResponse.json({ error: 'Parcela já quitada' }, { status: 400 });
  if (!(inst.partialPaid > 0)) return NextResponse.json({ error: 'Nenhum pagamento registrado nesta parcela' }, { status: 400 });

  const today = new Date().toISOString().slice(0, 10);
  const paid  = parseFloat(inst.partialPaid.toFixed(2));
  inst.status           = 'paid';
  inst.paidDate         = today;
  inst.paidAmount       = paid;
  inst.lateInterestPaid = Math.max(0, parseFloat((paid - (parseFloat(inst.value) || 0)).toFixed(2)));
  inst.partialPaid      = 0;
  inst.forgiven         = true;
  inst.creditPaid       = false;
  inst.dueSent          = true;
  inst.overdueSent      = true;
  inst.penaltyApplied   = true;

  const allSettled = debt.installmentList.every(p => ['paid', 'partial', 'skipped'].includes(p.status));
  debt.status = allSettled ? 'paid'
    : (debt.installmentList.some(p => !['paid', 'partial', 'skipped'].includes(p.status) && p.dueDate < today) ? 'overdue' : 'pending');

  await Activity.create({ tenant, text: `🧾 Restante ignorado: <strong>${debt.name}</strong> — Parcela ${inst.number}/${debt.installments} quitada com R$ ${BRL(paid)}`, type: 'info' });
  if (allSettled) await Activity.create({ tenant, text: `✅ Dívida quitada: <strong>${debt.name}</strong> — ${debt.product}`, type: 'success' });
  await debt.save();
  return NextResponse.json(debt.toJSON());
}
