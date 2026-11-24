import { getIronSession } from 'iron-session';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SessionData, SessionUser, sessionOptions } from './session';
import { DbConnectionConfig, getDefaultConnectionLabel, getMysqlConfig, resolveDbConfig, useFirebird, useMysql } from './connection';
import { testConnection } from './firebird';
import { testMysqlConnection } from './mysql';
import { dbGet, dbRun } from './db';
import { nextOrgCode } from './catalog';

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions);
}

export async function requireUser() {
  const session = await getSession();
  if (!session.user?.org_code) redirect('/login');
  return syncSessionOrg(session.user);
}

async function syncSessionOrg(user: SessionUser): Promise<SessionUser> {
  const config = await getDbConfig();
  let org = user.org_register
    ? await dbGet<{ code: string; name: string; register: string }>(
        config,
        'SELECT code, name, register FROM organizations WHERE register = ?',
        [user.org_register]
      )
    : undefined;
  if (!org && user.org_code) {
    org = await dbGet<{ code: string; name: string; register: string }>(
      config,
      'SELECT code, name, register FROM organizations WHERE code = ?',
      [user.org_code]
    );
  }
  if (!org) {
    const code = user.org_code || (await nextOrgCode(config));
    await dbRun(config, 'INSERT INTO organizations (register, name, code) VALUES (?, ?, ?)', [
      user.org_register || `ORG${code}`,
      user.org_name || 'Байгууллага',
      code,
    ]);
    org = await dbGet<{ code: string; name: string; register: string }>(
      config,
      'SELECT code, name, register FROM organizations WHERE register = ?',
      [user.org_register || `ORG${code}`]
    );
  }
  if (!org) redirect('/login');

  const dbUser = await dbGet<{ id: number }>(
    config,
    'SELECT id FROM users WHERE org_code = ? AND username = ?',
    [org.code, user.username]
  );

  return {
    ...user,
    id: dbUser?.id ?? user.id,
    org_code: org.code,
    org_name: org.name,
    org_register: org.register,
  };
}

export async function getDbConfig(): Promise<DbConnectionConfig | undefined> {
  if (useMysql()) return getMysqlConfig();
  const session = await getSession();
  if (!useFirebird()) return undefined;
  return resolveDbConfig(session.dbConnection || getDefaultConnectionLabel());
}

export async function validateDbConnection(connection: string): Promise<string | null> {
  if (useMysql()) {
    const config = getMysqlConfig();
    const ok = await testMysqlConnection(config);
    if (!ok) return `MySQL холболт амжилтгүй: ${config.label}`;
    return null;
  }
  if (!useFirebird()) return null;
  const config = resolveDbConfig(connection);
  const ok = await testConnection(config);
  if (!ok) return `Баазын холболт амжилтгүй: ${connection}`;
  return null;
}

export function today() {
  return new Date().toISOString().split('T')[0];
}

export function formatMoney(n: number) {
  return n.toLocaleString('mn-MN') + ' ₮';
}
