import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifySessionToken, createSessionToken, sessionCookieOptions } from '@/lib/auth';
import { connectDB } from '@/lib/mongodb';
import { Tenant } from '@/lib/models/Tenant';

export async function POST(request, { params }) {
  // Verifica que quem chama é master
  const cookieStore = await cookies();
  const token = cookieStore.get('df_session')?.value;
  if (!token) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });

  const session = await verifySessionToken(token);
  if (!session || session.role !== 'master') {
    return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
  }

  await connectDB();
  const { id } = await params;
  const tenant = await Tenant.findById(id);
  if (!tenant) return NextResponse.json({ error: 'Tenant não encontrado' }, { status: 404 });

  // Cria sessão como esse tenant (impersonation)
  const newToken = await createSessionToken({ role: 'admin', tenant: tenant.tenant });
  const response = NextResponse.json({ ok: true, tenant: tenant.tenant });
  response.cookies.set(sessionCookieOptions(newToken));
  return response;
}
