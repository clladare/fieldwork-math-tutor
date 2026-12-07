import test from 'node:test';
import assert from 'node:assert/strict';
import { existingUser, signIn, saveProgress, loadProgress } from '../tutor.js';

const instructor = { uuid: crypto.randomUUID(), username: 'test-instructor' };
const student = { uuid: crypto.randomUUID(), username: 'test-student' };

function installPuter(t) {
  const previous = globalThis.puter;
  const puter = {
    authToken: instructor.uuid,
    auth: {
      isSignedIn: () => Boolean(puter.authToken),
      getUser: async () => (puter.authToken === student.uuid ? student : instructor),
    },
    ai: {},
  };
  globalThis.puter = puter;
  t.after(() => {
    if (previous === undefined) delete globalThis.puter;
    else globalThis.puter = previous;
  });
  return puter;
}

test('explicit sign-in opens the chooser on click even with an instructor session; restore is silent', async (t) => {
  const puter = installPuter(t);
  const choice = Promise.withResolvers();
  puter.auth.signIn = t.mock.fn(async (options) => {
    assert.deepEqual(options, { request_auth: true, attempt_temp_user_creation: false });
    await choice.promise;
    puter.authToken = student.uuid;
    return { success: true, token: student.uuid, username: 'unverified-popup-name' };
  });
  assert.deepEqual(await existingUser(), { id: instructor.uuid, name: instructor.username });
  assert.equal(puter.auth.signIn.mock.callCount(), 0);
  const selected = signIn();
  assert.equal(puter.auth.signIn.mock.callCount(), 1);
  choice.resolve();
  assert.deepEqual(await selected, { id: student.uuid, name: student.username });
  puter.authToken = null;
  assert.equal(await existingUser(), null);
  assert.equal(puter.auth.signIn.mock.callCount(), 1);
});

test('a cancelled or blocked chooser preserves the session and never reports the old account as the choice', async (t) => {
  const puter = installPuter(t);
  for (const [error, expected] of [
    ['auth_window_closed', /window closed/i],
    ['popup_blocked', /allow the Puter sign-in popup/i],
  ]) {
    puter.auth.signIn = async () => {
      throw { error };
    };
    await assert.rejects(signIn(), expected);
    assert.equal(puter.authToken, instructor.uuid);
  }
  puter.auth.signIn = async () => ({ success: true, token: student.uuid });
  await assert.rejects(signIn(), /sign-in did not finish/i);
});

test('a late progress read or write from the previous account cannot enter the new account', async (t) => {
  const puter = installPuter(t);
  const request = Promise.withResolvers();
  const reading = Promise.withResolvers();
  puter.kv = {
    set: t.mock.fn(async () => true),
    list: t.mock.fn(() => {
      reading.resolve();
      return request.promise;
    }),
  };
  const pending = loadProgress(instructor.uuid);
  await reading.promise;
  puter.authToken = student.uuid;
  request.resolve([]);
  await assert.rejects(pending, /account changed/);
  await assert.rejects(saveProgress(instructor.uuid, 'device', {}), /account changed/);
  await assert.rejects(loadProgress(instructor.uuid), /account changed/);
  assert.equal(puter.kv.set.mock.callCount(), 0);
  assert.equal(puter.kv.list.mock.callCount(), 1);

  const identity = Promise.withResolvers();
  puter.authToken = instructor.uuid;
  puter.auth.getUser = () => identity.promise;
  const saving = saveProgress(instructor.uuid, 'device', {});
  puter.authToken = student.uuid;
  identity.resolve(instructor);
  await assert.rejects(saving, /account changed/);
  assert.equal(puter.kv.set.mock.callCount(), 0);
});
