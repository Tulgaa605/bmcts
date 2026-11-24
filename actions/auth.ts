'use server';

import bcrypt from 'bcryptjs';
import { redirect } from 'next/navigation';
import { dbGet } from '@/lib/db';
import { getSession, validateDbConnection } from '@/lib/auth';
import { getDefaultConnectionLabel, getMysqlConfig, resolveDbConfig, useFirebird, useMysql } from '@/lib/connection';

export async function loginAction(formData: FormData) {
  const register = formData.get('register') as string;
  const username = formData.get('username') as string;
  const password = formData.get('password') as string;
  const dbConnection = (formData.get('db_connection') as string) || getDefaultConnectionLabel();

  const connError = await validateDbConnection(dbConnection);
  if (connError) return { error: connError };

  const config = useMysql() ? getMysqlConfig() : useFirebird() ? resolveDbConfig(dbConnection) : undefined;

  const org = await dbGet<{ code: string; register: string; name: string }>(
    config,
    'SELECT code, register, name FROM organizations WHERE register = ?',
    [register]
  );

  if (!org) return { error: 'Байгууллагын регистер олдсонгүй' };

  const user = await dbGet<{ id: number; username: string; password: string; full_name: string }>(
    config,
    'SELECT id, username, password, full_name FROM users WHERE org_code = ? AND username = ?',
    [org.code, username]
  );

  if (!user || !bcrypt.compareSync(password, user.password)) {
    return { error: 'Хэрэглэгчийн нэр эсвэл нууц үг буруу' };
  }

  const session = await getSession();
  session.user = {
    id: user.id,
    org_code: org.code,
    username: user.username,
    full_name: user.full_name,
    org_name: org.name,
    org_register: org.register,
  };
  session.dbConnection = dbConnection;
  await session.save();
  const next = formData.get('next') as string;
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
  redirect(safeNext);
}

export async function logoutAction() {
  const session = await getSession();
  session.destroy();
  redirect('/login');
}
