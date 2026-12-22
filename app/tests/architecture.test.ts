import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LIB = join(__dirname, '..', 'lib');

it.each(readdirSync(LIB))('lib/%s does not depend on the Homey SDK or on code outside lib', (file) => {
  const imports = [...readFileSync(join(LIB, file), 'utf8').matchAll(/from '([^']+)'/g)].map((match) => match[1]);
  expect(imports.filter((name) => name?.startsWith('node:') !== true && name?.startsWith('./') !== true)).toEqual([]);
});
