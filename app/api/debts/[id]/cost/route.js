import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { Debt } from '@/lib/models/Debt';
import { Activity } from '@/lib/models/Activity';

// PATCH /api/debts/[id]/cost — define ou atualiza o custo do produto
export async function PATCH(request, { params }) {
  await connectDB();
  const tenant = request.headers.get('x-tenant') || 'default';
  const { id } = await params;
  const body   = await request.json();

  const cost = parseFloat(body.cost);
  if (!cost || cost <= 0) {
    return NextResponse.json({ error: 'Custo inválido' }, { status: 400 });
  }

  const debt = await Debt.findOne({ _id: id, tenant });
  if (!debt) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });

  debt.cost = cost;
  await debt.save();

  await Activity.create({
    tenant,
    text: `Custo adicionado: <strong>${debt.name}</strong> — ${debt.product} · R$ ${cost.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
    type: 'info',
  });

  return NextResponse.json(debt.toJSON());
}
