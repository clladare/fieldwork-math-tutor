import { loadSdk } from './ui.js';
const status = document.getElementById('identity-status');
try {
  await loadSdk();
  if (!puter.auth.isSignedIn())
    status.textContent = 'Sign in at the practice desk to see your account identity.';
  else {
    const account = await puter.auth.getUser();
    document.getElementById('username').textContent = account.username;
    document.getElementById('account-id').textContent = account.uuid;
    document.getElementById('identity').hidden = false;
    status.textContent = 'This is the account used for your Fieldwork progress.';
  }
} catch {
  status.textContent =
    'Account identity is currently unavailable. Please reconnect at the practice desk.';
}
