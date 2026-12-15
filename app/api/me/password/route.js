import { NextResponse }  from 'next/server';
import bcrypt            from 'bcryptjs';
import { connectDB }     from '@/lib/mongodb';
import { Tenant }        from '@/lib/models/Tenant';
import { Activity }      from '@/lib/models/Activity';
import { passwordInUse } from '@/lib/auth';
import { encryptText }   from '@/lib/secretBox';

// POST /api/me/password — o próprio usuário troca a senha (precisa da senha atual)
export async function POST(request) {
  const tenant = request.headers.get('x-tenant');
  if (!tenant || request.headers.get('x-role') === 'master') {
    return NextResponse.json({ error: 'Disponível apenas para usuários' }, { status: 403 });
  }
  const { current, next } = await request.json();
  if (!current || !next) return NextResponse.json({ error: 'Preencha todos os campos' }, { status: 400 });
  if (String(next).length < 4) return NextResponse.json({ error: 'A nova senha precisa ter pelo menos 4 caracteres' }, { status: 400 });

  await connectDB();
  const doc = await Tenant.findOne({ tenant });
  if (!doc) return NextResponse.json({ error: 'Usuário não encontrado' }, { status: 404 });
  if (!(await bcrypt.compare(current, doc.passwordHash))) {
    return NextResponse.json({ error: 'Senha atual incorreta' }, { status: 400 });
  }
  if (await passwordInUse(next, tenant)) {
    return NextResponse.json({ error: 'Essa senha não pode ser usada. Escolha outra.' }, { status: 409 });
  }

  doc.passwordHash = await bcrypt.hash(next, 10);
  doc.passwordEnc  = encryptText(next);
  await doc.save();
  await Activity.create({ tenant, text: '🔒 Senha de acesso alterada', type: 'info' });
  return NextResponse.json({ ok: true });
}
