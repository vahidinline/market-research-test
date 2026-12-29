import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { hash, randomUUID } from './store.mjs';
import { fail, json } from './http-utils.mjs';
const token = () => randomBytes(32).toString('hex');
function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 32).toString('hex');
}
function matches(password, stored = '') {
  try {
    const [salt, value] = stored.split(':');
    const actual = Buffer.from(passwordHash(password, salt).split(':')[1], 'hex');
    const expected = Buffer.from(value, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
}
const cookie = (value, secure, age = 604800) => `mr_session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
export async function bootstrap(db) {
  const email = String(process.env.ROOT_EMAIL || '').trim().toLowerCase();
  const password = process.env.ROOT_PASSWORD || '';
  if (!email || !password) return;
  if (password.length < 10) console.warn('ROOT_PASSWORD is short; use at least 10 characters for production.');
  if (await db.collection('users').findOne({ email }, { projection: { _id: 1 } })) return;
  await db.collection('users').updateOne({ email }, { $setOnInsert: { _id: randomUUID(), email, passwordHash: passwordHash(password), role: 'root', createdAt: new Date() } }, { upsert: true });
}
// Only in-process worker requests can carry this identity.
export const workerUsers = new WeakMap();
export async function currentUser(request, db) {
  if (workerUsers.has(request)) return db.collection('users').findOne({_id:workerUsers.get(request),disabled:{$ne:true},role:'root'});
  const raw = request.headers.get('cookie')?.split(';').map(x => x.trim()).find(x => x.startsWith('mr_session='))?.slice(11);
  if (!raw) return null;
  const session = await db.collection('sessions').findOne({ _id: hash(raw), expiresAt: { $gt: new Date() } });
  if (!session) return null;
  return db.collection('users').findOne({ _id: session.userId, disabled: { $ne: true } }, { projection: { passwordHash: 0 } });
}
export async function requireUser(request, db, root = false) {
  const user = await currentUser(request, db);
  if (!user || (root && user.role !== 'root')) throw fail(user ? 403 : 401, 'دسترسی مجاز نیست.');
  return user;
}
const publicUser = u => u && ({ id: u._id, email: u.email, role: u.role });
export async function auth(request, db) {
  const action = new URL(request.url).pathname.split('/').pop();
  const secure = process.env.COOKIE_SECURE === 'true' || new URL(request.url).protocol === 'https:';
  if (action === 'me' && request.method === 'GET') return json({ user: publicUser(await currentUser(request, db)) });
  if (request.method !== 'POST') throw fail(405, 'POST required');
  if (action === 'logout') {
    const raw = request.headers.get('cookie')?.split(';').map(x => x.trim()).find(x => x.startsWith('mr_session='))?.slice(11);
    if (raw) await db.collection('sessions').deleteOne({ _id: hash(raw) });
    return json({ ok: true }, 200, { 'set-cookie': cookie('', secure, 0) });
  }
  const body = await request.json();
  if (action === 'login') {
    const email = String(body.email || '').trim().toLowerCase();
    const attempts = db.collection('login_attempts');
    const key = hash(email + '|' + (request.headers.get('x-real-ip') || 'client'));
    const record = await attempts.findOne({ _id: key });
    if (record?.until > new Date() && record.count >= 10) throw fail(429, 'تعداد تلاش‌ها بیش از حد است.');
    const user = await db.collection('users').findOne({ email, disabled: { $ne: true } });
    if (!user || !matches(String(body.password || ''), user.passwordHash)) {
      await attempts.updateOne({ _id: key }, { $inc: { count: 1 }, $set: { until: new Date(Date.now() + 900000) } }, { upsert: true });
      throw fail(401, 'ایمیل یا رمز عبور نادرست است.');
    }
    await attempts.deleteOne({ _id: key });
    const raw = token();
    await db.collection('sessions').insertOne({ _id: hash(raw), userId: user._id, expiresAt: new Date(Date.now() + 604800000) });
    return json({ user: publicUser(user) }, 200, { 'set-cookie': cookie(raw, secure) });
  }
  if (action === 'invite') {
    await requireUser(request, db, true);
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, 'Invalid email');
    const raw = token();
    await db.collection('invitations').insertOne({ _id: hash(raw), email, permissions: body.permissions || {}, expiresAt: new Date(Date.now() + 172800000) });
    return json({ ok: true, token: raw, expiresInHours: 48 });
  }
  if (action === 'accept') {
    if (String(body.password || '').length < 10) throw fail(400, 'Password must be at least 10 characters');
    const inv = await db.collection('invitations').findOneAndDelete({ _id: hash(String(body.token || '')), expiresAt: { $gt: new Date() } });
    if (!inv) throw fail(400, 'Invitation expired');
    if (await db.collection('users').findOne({ email: inv.email })) throw fail(409, 'Account already exists');
    await db.collection('users').insertOne({ _id: randomUUID(), email: inv.email, role: 'member', permissions: inv.permissions, passwordHash: passwordHash(body.password), createdAt: new Date() });
    return json({ ok: true });
  }
  throw fail(404, 'Unknown auth action');
}
