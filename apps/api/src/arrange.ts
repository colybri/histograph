/**
 * Publishes what was decided about the imported states, in the name of an administrator. It can
 * run again: it only does what is left.
 */
import arrangement from '../../../data/arrangement.json' with { type: 'json' };
import { arrange } from './arrangement.ts';
import { connect } from './config.ts';

const [email] = process.argv.slice(2);
if (!email) throw new Error('Usage: arrange.ts <email of an administrator>');

const { database } = connect();
try {
  const member = await database
    .selectFrom('member')
    .selectAll()
    .where('email', '=', email.trim().toLowerCase())
    .where('role', '=', 'admin')
    .where('active', '=', true)
    .executeTakeFirst();
  if (!member) throw new Error(`${email} is not an administrator`);
  const { merged, turned } = await arrange(database, member, arrangement);
  console.log(`Published: ${merged} states merged into others, and ${turned} turned into regions`);
} finally {
  await database.destroy();
}
