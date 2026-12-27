import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';

let env;
before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-finappcial', firestore: { rules: readFileSync('firestore.rules', 'utf8') } }); });
after(() => env.cleanup());

test('cada quien accede solo a lo suyo', async () => {
  const ana = env.authenticatedContext('ana').firestore();
  await assertSucceeds(setDoc(doc(ana, 'users/ana/config/main'), { a: 1 }));
  await assertSucceeds(getDoc(doc(ana, 'users/ana/config/main')));
  await assertFails(getDoc(doc(ana, 'users/beto/config/main')));
  await assertFails(setDoc(doc(ana, 'users/beto/config/main'), { a: 1 }));
  await assertFails(getDoc(doc(ana, 'otra/cosa')));
});
test('sin sesión no se accede a nada', async () => {
  const nadie = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(nadie, 'users/ana/config/main')));
});
