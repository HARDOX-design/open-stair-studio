import appPackage from '../package.json' with { type: 'json' };

export const feedbackVersion = appPackage.version;
export const feedbackRepo = 'OpenAEC-Foundation/open-stair-studio';
const endpoint = 'https://open-feedback-studio.pages.dev/api/feedback';
// Set this build variable only after the service registers this public repository.
const registeredApp = import.meta.env?.VITE_FEEDBACK_APP_ID;
export const feedbackEnabled = registeredApp === appPackage.name;

const categories = ['bug', 'feature', 'general'];
const sentiments = ['Frustrated', 'Neutral', 'Happy'];
const emailFormat = /^[^\s@.]+(?:\.[^\s@.]+)*@[^\s@.]+(?:\.[^\s@.]+)+$/;

const trimmed = value => typeof value === 'string' ? value.trim() : '';

export function validateFeedback(form) {
  const length = trimmed(form?.message).length;
  const email = trimmed(form?.email);
  const messageValid = length >= 10 && length <= 5000;
  const emailValid = !email || emailFormat.test(email);
  return { valid: messageValid && emailValid && categories.includes(form?.category), messageValid, emailValid, length };
}

function buildPayload(form, app) {
  const payload = { app, category: form.category, message: trimmed(form.message), appVersion: appPackage.version };
  const email = trimmed(form.email);
  const fullname = trimmed(form.fullname);
  if (email) payload.email = email;
  if (fullname) payload.fullname = fullname;
  if (sentiments.includes(form.sentiment)) payload.sentiment = form.sentiment;
  return payload;
}

export function createFeedbackSender(registeredId) {
  return async function send(form, { fetchImpl = globalThis.fetch } = {}) {
    if (registeredId !== appPackage.name) return { ok: false, reason: 'unregistered' };
    if (!validateFeedback(form).valid) return { ok: false, reason: 'invalid' };
    return postFeedback(form, fetchImpl, registeredId);
  };
}

export const sendFeedback = createFeedbackSender(registeredApp);

async function postFeedback(form, fetchImpl, app) {
  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify(buildPayload(form, app)),
    });
  } catch {
    return { ok: false, reason: 'network' };
  }
  if (response?.status === 400) return { ok: false, reason: 'invalid' };
  if (response?.status === 409) return { ok: false, reason: 'duplicate' };
  if (response?.status === 429) return { ok: false, reason: 'rate-limit' };
  if (!response?.ok) return { ok: false, reason: 'server' };

  try {
    const result = await response.json();
    if (result?.success === true) {
      const issueUrl = typeof result.githubIssueUrl === 'string' && result.githubIssueUrl.startsWith('https://github.com/')
        ? result.githubIssueUrl : null;
      return { ok: true, issueUrl };
    }
  } catch {
    // A successful HTTP response without the service's receipt is unconfirmed.
  }
  return { ok: false, reason: 'server' };
}
