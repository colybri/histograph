/**
 * Adds an administrator, and prints the link where they choose their password. For the first one,
 * and for whoever loses theirs when nobody else can help: with a known email, it opens their access.
 */
import { connect } from './config.ts';
import { addMember, changeMember } from './members.ts';

const [email, name] = process.argv.slice(2);
if (!email) throw new Error('Usage: add-admin.ts <email> [name]');

const { database, auth } = connect();
try {
  const known = await database
    .selectFrom('member')
    .select('id')
    .where('email', '=', email.trim().toLowerCase())
    .executeTakeFirst();
  const { id } = known
    ? await changeMember(database, known.id, { role: 'admin', active: true })
    : await addMember(database, { email, name: name || email, role: 'admin' });
  const { url, expiresAt } = await auth.createLink(id);
  console.log(`Choose the password here, before ${expiresAt.toISOString()}:\n${url}`);
} finally {
  await database.destroy();
}
