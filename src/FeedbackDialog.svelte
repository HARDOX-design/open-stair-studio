<script>
  import { tick } from 'svelte';
  import { invoke, isTauri } from '@tauri-apps/api/core';
  import Icon from './Icon.svelte';
  import { feedbackEnabled, feedbackRepo, feedbackVersion, sendFeedback, validateFeedback } from './feedback.js';

  const emptyForm = () => ({ category: 'bug', message: '', email: '', fullname: '', sentiment: '' });
  const errors = {
    invalid: 'De service heeft deze melding afgewezen. Controleer je tekst en de ingevulde gegevens.',
    duplicate: 'Deze melding is al ontvangen.',
    'rate-limit': 'Je hebt de uurlimiet bereikt. Probeer het over een uur opnieuw.',
    network: 'Er is geen verbinding met Open Feedback Studio. Controleer je internetverbinding en probeer het opnieuw.',
    server: 'Open Feedback Studio kon je melding niet verwerken. Probeer het later opnieuw.',
    unregistered: 'Versturen wordt beschikbaar zodra Open Stair Studio bij Open Feedback Studio is geregistreerd.'
  };

  let form = $state(emptyForm());
  let validation = $derived(validateFeedback(form));
  let phase = $state('writing');
  let error = $state('');
  let issueUrl = $state(null);
  let openingIssue = $state(false);
  let showIssueAddress = $state(false);
  let addressInput = $state();
  let dialog, opener;
  let messageInput = $state();
  let confirmation = $state();

  function openDialog() {
    dialog.showModal();
    if (phase === 'writing') messageInput.focus();
    else if (phase === 'sent') confirmation.focus();
  }

  function afterClose() {
    if (phase === 'sent') {
      form = emptyForm();
      phase = 'writing';
      issueUrl = null;
      showIssueAddress = false;
    }
    opener.focus();
  }

  async function openIssue() {
    if (!issueUrl || openingIssue) return;
    const url = issueUrl;
    openingIssue = true;
    try {
      await invoke('open_feedback_issue', { url });
      showIssueAddress = false;
    } catch {
      if (issueUrl === url) {
        showIssueAddress = true;
        await tick();
        if (dialog.open) {
          addressInput.focus();
          addressInput.select();
        }
      }
    } finally {
      openingIssue = false;
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (!feedbackEnabled || !validation.valid || phase !== 'writing') return;
    phase = 'sending';
    error = '';
    const result = await sendFeedback({ ...form });
    if (!result.ok) {
      error = errors[result.reason];
      phase = 'writing';
      return;
    }
    issueUrl = result.issueUrl;
    phase = 'sent';
    await tick();
    if (dialog.open) confirmation.focus();
  }
</script>

<button type="button" class="quick-button feedback-button" bind:this={opener} title="Feedback geven"
  aria-haspopup="dialog" onclick={openDialog}><Icon name="feedback.github-issue" />Feedback</button>

<dialog bind:this={dialog} class="oa-dialog feedback-dialog" aria-labelledby="feedback-title"
  onclose={afterClose} onkeydown={event => event.stopPropagation()}>
  <header>
    <h2 id="feedback-title" class="oa-heading oa-heading--dialog">Feedback geven</h2>
    <button type="button" class="oa-icon-button oa-icon-button--small" aria-label="Sluiten" onclick={() => dialog.close()}><Icon name="ui.close" /></button>
  </header>

  {#if phase === 'sent'}
    <section class="confirmation">
      <h3 bind:this={confirmation} tabindex="-1">Bedankt voor je feedback!</h3>
      {#if issueUrl}
        {#if isTauri()}
          <button type="button" class="result-link" disabled={openingIssue} onclick={openIssue}>Bekijk op GitHub</button>
          {#if showIssueAddress}
            <p role="alert">De standaardbrowser kon niet starten. Kopieer de link en open hem in je browser.</p>
            <label>Link naar de melding<input class="oa-field" bind:this={addressInput} value={issueUrl} readonly /></label>
          {/if}
        {:else}
          <a class="result-link" href={issueUrl} target="_blank" rel="noopener noreferrer">Bekijk op GitHub</a>
        {/if}
      {:else}
        <p>De makers zien je melding in hun overzicht.</p>
      {/if}
    </section>
    <footer class="oa-dialog-actions"><button class="oa-button oa-button--primary" type="button" onclick={() => dialog.close()}>Gereed</button></footer>
  {:else}
    <form onsubmit={submit} novalidate>
      <fieldset class="fields" disabled={phase === 'sending'}>
        <div class="pair">
          <label>Soort melding
            <select class="oa-field" bind:value={form.category}>
              <option value="bug">Fout</option><option value="feature">Idee</option><option value="general">Vraag of opmerking</option>
            </select>
          </label>
          <label>Hoe bevalt het? <span class="optional">(optioneel)</span>
            <select class="oa-field" bind:value={form.sentiment}>
              <option value="">Geen keuze</option><option value="Frustrated">Gefrustreerd</option><option value="Neutral">Neutraal</option><option value="Happy">Tevreden</option>
            </select>
          </label>
        </div>
        <div>
          <label for="feedback-message">Je bericht</label>
          <textarea class="oa-field" id="feedback-message" bind:this={messageInput} bind:value={form.message}
            required minlength="10" maxlength="5000" rows="4" aria-describedby="feedback-count"
            aria-invalid={form.message.length > 0 && !validation.messageValid}></textarea>
          <div id="feedback-count" class="count"><span>10 tot 5000 tekens</span><span>{validation.length} / 5000</span></div>
        </div>
        <div class="pair">
          <div>
            <label for="feedback-email">E-mailadres <span class="optional">(optioneel)</span></label>
            <input class="oa-field" id="feedback-email" type="email" autocomplete="email" bind:value={form.email}
              aria-invalid={!validation.emailValid} aria-describedby="feedback-email-hint" />
            <small id="feedback-email-hint" class:problem={!validation.emailValid}>{validation.emailValid ? 'Alleen als je een reactie wilt.' : 'Vul een geldig e-mailadres in.'}</small>
          </div>
          <div>
            <label for="feedback-name">Naam <span class="optional">(optioneel)</span></label>
            <input class="oa-field" id="feedback-name" type="text" autocomplete="name" bind:value={form.fullname} aria-describedby="feedback-name-hint" />
            <small id="feedback-name-hint">Kan bij de melding getoond worden.</small>
          </div>
        </div>
      </fieldset>
      <div class="privacy">
        <p>Je melding wordt een openbaar issue op GitHub in <strong>{feedbackRepo}</strong>. Zet er niets in dat je niet wilt delen. Je e-mailadres komt niet in het issue. Je hebt geen GitHub-account nodig.</p>
        <p>Open Feedback Studio ontvangt wat je hier invult en de appversie ({feedbackVersion}). Projectgegevens, bestandsinhoud, paden en gebruikersnamen worden niet automatisch meegestuurd.</p>
      </div>
      {#if !feedbackEnabled}<p class="unavailable">{errors.unregistered}</p>{/if}
      {#if error}<p class="problem" role="alert">{error}</p>{/if}
      <footer class="oa-dialog-actions">
        <button type="button" class="oa-button" onclick={() => dialog.close()}>Sluiten</button>
        <button type="submit" class="oa-button oa-button--primary" disabled={!feedbackEnabled || !validation.valid || phase === 'sending'}>
          {phase === 'sending' ? 'Bezig met versturen…' : 'Versturen'}
        </button>
      </footer>
    </form>
  {/if}
</dialog>

<style>
  .feedback-button { width: auto; padding-inline: 7px; gap: 5px; }
  .feedback-dialog { margin: auto; width: min(540px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); overflow: auto; border: 1px solid var(--oa-border); font: var(--oa-size-body)/1.5 var(--oa-font-body); text-align: left; user-select: text; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
  form, .fields { display: grid; gap: 14px; }
  .fields { min-width: 0; border: 0; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  label { display: block; color: var(--oa-text); font-weight: var(--oa-weight-medium); }
  .oa-field { display: block; width: 100%; margin-top: 4px; font-family: inherit; }
  textarea.oa-field { height: auto; min-height: 82px; padding: 7px 9px; resize: vertical; line-height: 1.5; }
  .oa-field:focus-visible, a:focus-visible, h3:focus-visible { outline: 2px solid var(--oa-focus); outline-offset: 1px; }
  .oa-field[aria-invalid="true"] { border-color: var(--oa-error); }
  .optional, small, .count { color: var(--oa-text-secondary); font-size: var(--oa-size-label); font-weight: normal; }
  small, .count { display: block; margin-top: 3px; }
  .count { display: flex; justify-content: space-between; font-variant-numeric: tabular-nums; }
  .privacy { display: grid; gap: 5px; border-top: 1px solid var(--oa-border); padding-top: 12px; }
  .privacy p:last-child { color: var(--oa-text-secondary); }
  .unavailable { padding: 6px 9px; border-inline-start: 3px solid var(--oa-info); background: var(--oa-info-tint); }
  .problem { color: var(--oa-error); }
  footer.oa-dialog-actions { margin-top: 0; }
  .confirmation { display: grid; gap: 10px; padding-bottom: 18px; }
  .result-link { color: var(--oa-accent-text); text-decoration: underline; width: fit-content; }
  @media (max-width: 450px) { .pair { grid-template-columns: 1fr; } }
</style>
