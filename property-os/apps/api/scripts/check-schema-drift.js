#!/usr/bin/env node
/**
 * Schema drift check (UAT finding C2).
 *
 * Usage:
 *   node scripts/check-schema-drift.js                 # runs `typeorm schema:log -d dist/data-source.js`
 *   node scripts/check-schema-drift.js --file out.sql  # check a saved schema:log output (or "-" for stdin)
 *
 * Exits 1 if the entities and the migrated DB differ by anything other than the
 * known, deliberate, cosmetic differences listed below. Every allowlist entry
 * says WHY it is tolerated; add new entries only with a justification.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ENUM_RENAMES = [
  'user_role_enum',
  'discount_type_enum',
  'pricing_rule_type_enum',
  'hk_task_type_enum',
  'hk_task_status_enum',
  'hk_task_priority_enum',
];
const NEW_ENUMS = [
  'users_role_enum',
  'promo_codes_discount_type_enum',
  'pricing_rules_rule_type_enum',
  'housekeeping_tasks_task_type_enum',
  'housekeeping_tasks_status_enum',
  'housekeeping_tasks_priority_enum',
];
const alt = (xs) => `(?:${xs.join('|')})`;

// [regex, reason]
const ALLOW = [
  // GiST exclusion constraint is created by raw SQL, invisible to entity metadata. Must NEVER be dropped by us.
  [/^ALTER TABLE "bookings" DROP CONSTRAINT "prevent_double_booking"$/, 'GiST double-booking constraint is not in entity metadata'],
  // FK renames: checked per table below (adds must never exceed drops). Some FKs exist in migrations but are not declared on the entity (billing_events, guest_access_tokens, subscriptions): the schema keeps them, which is safe.
  [/^ALTER TABLE "\w+" DROP CONSTRAINT "FK_\w+"$/, 'FK rename (drop half)', 'fkDrop'],
  [/^ALTER TABLE "\w+" ADD CONSTRAINT "FK_\w+" FOREIGN KEY .*$/, 'FK rename (add half)', 'fkAdd'],
  // Unique constraint <-> unique index swaps (uniqueness already enforced either way).
  [/^ALTER TABLE "promo_codes" DROP CONSTRAINT "UQ_promo_codes_property_code"$/, 'unique constraint vs index'],
  [/^ALTER TABLE "email_templates" DROP CONSTRAINT "UQ_email_templates_type"$/, 'unique constraint vs index'],
  [/^ALTER TABLE "subscriptions" DROP CONSTRAINT "uniq_subscriptions_user"$/, 'unique constraint vs index'],
  [/^CREATE UNIQUE INDEX "idx_promo_codes_code" ON "promo_codes" \("property_id", "code"\)$/, 'unique constraint vs index'],
  [/^CREATE UNIQUE INDEX "idx_email_templates_unique" ON "email_templates" \("property_id", "template_type"\)$/, 'unique constraint vs index'],
  [/^CREATE UNIQUE INDEX "uniq_subscriptions_user" ON "subscriptions" \("user_id"\)$/, 'unique constraint vs index'],
  // users varchar(n) -> varchar churn; rewriting would DROP COLUMN (data loss) for no gain.
  [/^ALTER TABLE "users" DROP CONSTRAINT "UQ_\w+"$/, 'users varchar churn'],
  [/^ALTER TABLE "users" ADD CONSTRAINT "UQ_\w+" UNIQUE \("email"\)$/, 'users varchar churn'],
  [/^ALTER TABLE "users" (?:DROP COLUMN "\w+"|ADD "(?:email|password_hash|first_name|last_name|phone|avatar_url)" character varying(?: NOT NULL)?)$/, 'users varchar churn'],
  // Enum type renames (identical values, name only).
  [new RegExp(String.raw`^ALTER TYPE "public"\."${alt(ENUM_RENAMES)}" RENAME TO "${alt(ENUM_RENAMES)}_old"$`), 'enum rename'],
  [new RegExp(String.raw`^CREATE TYPE "public"\."${alt(NEW_ENUMS)}" AS ENUM\(.*\)$`), 'enum rename'],
  [new RegExp(String.raw`^ALTER TABLE "\w+" ALTER COLUMN "\w+" (?:DROP DEFAULT|SET DEFAULT '\w+'|TYPE "public"\."${alt(NEW_ENUMS)}" USING .*)$`), 'enum rename'],
  [new RegExp(String.raw`^DROP TYPE "public"\."${alt(ENUM_RENAMES)}_old"$`), 'enum rename'],
  // '14:00' vs '14:00:00' time defaults.
  [/^ALTER TABLE "properties" ALTER COLUMN "check_(?:in|out)_time" SET DEFAULT '\d\d:\d\d'$/, 'equivalent time default'],
];

function splitStatements(text) {
  return text
    .split('\n')
    .map((l) => l.trim())
    // Only SQL statements count; schema:log output also carries banners
    // (dotenv, deprecation warnings) that must not register as drift.
    .filter((l) => /^(ALTER|CREATE|DROP|COMMENT|INSERT|UPDATE)\s/i.test(l))
    .map((l) => l.replace(/;$/, ''));
}

function evaluate(statements) {
  const unexpected = [];
  const fkAdd = {};
  const fkDrop = {};
  for (const stmt of statements) {
    const hit = ALLOW.find(([re]) => re.test(stmt));
    if (!hit) {
      unexpected.push(stmt);
      continue;
    }
    const t = (stmt.match(/^ALTER TABLE "([a-z_]+)"/) || [])[1];
    if (hit[2] === 'fkAdd') fkAdd[t] = (fkAdd[t] || 0) + 1;
    if (hit[2] === 'fkDrop') fkDrop[t] = (fkDrop[t] || 0) + 1;
  }
  for (const t of Object.keys(fkAdd)) {
    if (fkAdd[t] > (fkDrop[t] || 0)) {
      unexpected.push('FK missing in DB for table ' + t + ': ' + fkAdd[t] + ' to add vs ' + (fkDrop[t] || 0) + ' renamed');
    }
  }
  return unexpected;
}

function readLog() {
  const i = process.argv.indexOf('--file');
  if (i !== -1) {
    const f = process.argv[i + 1];
    return fs.readFileSync(f === '-' ? 0 : f, 'utf8');
  }
  const cli = require.resolve('typeorm/cli.js');
  return execFileSync(process.execPath, [cli, 'schema:log', '-d', path.join('dist', 'data-source.js')], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

if (require.main === module) {
  const statements = splitStatements(readLog());
  const unexpected = evaluate(statements);
  if (unexpected.length) {
    console.error(`Schema drift detected: ${unexpected.length} unexpected statement(s):`);
    unexpected.forEach((s) => console.error('  ' + s));
    console.error('\nAdd a migration, or (if purely cosmetic) justify an entry in scripts/check-schema-drift.js.');
    process.exit(1);
  }
  console.log(`Schema OK: ${statements.length} tolerated cosmetic difference(s), no unexpected drift.`);
}

module.exports = { splitStatements, evaluate };
