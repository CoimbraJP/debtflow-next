import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { Debt } from '@/lib/models/Debt';
import { Activity } from '@/lib/models/Activity';

// POST /api/debts/[id]/installments — adiciona parcela manual (freeMode)
export async function POST(request, { params }) {
  await connectDB();
  const tenant   = request.headers.get('x-tenant') || 'default';
  const { id }   = await params;
  const body     = await request.json();

  const debt = await Debt.findOne({ _id: id, tenant });
  if (!debt) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });
  if (!debt.freeMode) return NextResponse.json({ error: 'Dívida não é modo livre' }, { status: 400 });

  const value     = parseFloat(body.value);
  const dueDate   = body.dueDate || new Date().toISOString().slice(0, 10);
  const type      = body.type === 'interest' ? 'interest' : 'principal';
  const alreadyPaid = body.alreadyPaid === true;
  const paidDate  = alreadyPaid ? (body.paidDate || new Date().toISOString().slice(0, 10)) : null;

  if (!value || value <= 0) return NextResponse.json({ error: 'Valor inválido' }, { status: 400 });

  const number = (debt.installmentList?.length || 0) + 1;

  debt.installmentList.push({
    number,
    value,
    originalValue: value,
    dueDate,
    status:        alreadyPaid ? 'paid' : 'pending',
    isPenalty:     false,
    penaltyRate:   0,
    penaltyApplied: alreadyPaid,
    dueSent:       alreadyPaid,
    overdueSent:   alreadyPaid,
    paidDate,
    paidAmount:    alreadyPaid ? value : null,
    carriedInterest: 0,
    creditPaid:    false,
    lateInterestPaid: 0,
    manualInterest: 0,
    isEntrada:     false,
    type,
  });

  // Recalcula status da dívida
  const allPaid = debt.installmentList.every(p => p.status === 'paid' || p.status === 'skipped');
  if (allPaid && debt.installmentList.length > 0) debt.status = 'paid';

  await debt.save();

  const typeLabel = type === 'interest' ? 'juros' : 'principal';
  const paidLabel = alreadyPaid ? ' (já pago)' : '';
  await Activity.create({
    tenant,
    text: `Parcela manual adicionada: <strong>${debt.name}</strong> — R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} · ${typeLabel}${paidLabel}`,
    type: 'info',
  });

  return NextResponse.json(debt.toJSON(), { status: 201 });
}
