document.addEventListener('DOMContentLoaded', () => {
  const byId = id => document.getElementById(id);
  const form = byId('plan-form');
  const nav = document.querySelector('.main-nav');
  const tabs = [...nav.querySelectorAll('[role="tab"]')];
  const panels = tabs.map(tab => byId(tab.getAttribute('aria-controls')));
  const stepNames = tabs.map(tab => tab.id.slice(4));
  const reviewStep = stepNames.at(-1);
  const completed = new Set();
  const continueButtons = [...form.querySelectorAll('[data-continue]')];
  const continueLabels = continueButtons.map(button => button.textContent);
  const desktop = matchMedia('(min-width: 62rem)');
  const preview = byId('plan-preview');
  const promptArea = byId('generated-prompt');
  const copy = byId('copy-prompt');
  const download = byId('download-prompt');
  const reviewButton = byId('complete-review');
  const claim = byId('btn-claim-cert');
  const certificate = byId('certificate-section');
  const certName = byId('cert-name');
  const customTopic = byId('custom-topic');
  const goal = byId('project-goal');
  const requiredFields = [byId('topic-ai'), customTopic, goal];
  let active = stepNames[0];
  let editing = '';
  let announcementTimer;
  let exportTimer;
  let lastExportMessage = '';
  let copyRequest = 0;

  function announce(message) {
    const region = byId('aria-live-announcer');
    clearTimeout(announcementTimer);
    region.textContent = '';
    announcementTimer = setTimeout(() => { region.textContent = message; }, 80);
  }

  function activate(tab) {
    const step = tab.id.slice(4);
    if (active === reviewStep || desktop.matches) preview.open = desktop.matches;
    active = step;
    if (editing !== step) editing = '';
    tabs.forEach((item, index) => {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;
      panels[index].hidden = !selected;
      panels[index].classList.toggle('active', selected);
    });
    continueButtons.forEach((button, index) => {
      button.textContent = button.dataset.continue === editing
        ? 'Save and Return to Review'
        : continueLabels[index];
    });
    byId('finish-review').hidden = step !== reviewStep;
    if (step === reviewStep) preview.open = true;
  }

  function openStep(step, edit = false) {
    editing = edit ? step : '';
    const index = stepNames.indexOf(step);
    activate(tabs[index]);
    panels[index].querySelector('h2').focus();
  }

  function stepsLeft() {
    return stepNames.slice(0, -1).filter(step => !completed.has(step));
  }

  function updateProgress() {
    const count = completed.size;
    const eligible = count === tabs.length;
    tabs.forEach(tab => {
      const explored = completed.has(tab.id.slice(4));
      tab.classList.toggle('explored', explored);
      byId('check-' + tab.id).hidden = !explored;
    });
    byId('exploration-count').textContent = `${count} of ${tabs.length} Tabs Explored`;
    byId('exploration-percent-badge').textContent = eligible ? '100% Completed' : `${Math.round(count / tabs.length * 100)}%`;
    claim.hidden = !eligible;
    if (!eligible) certificate.hidden = true;

    const remaining = stepsLeft();
    reviewButton.disabled = remaining.length > 0 || eligible;
    const next = byId('return-to-unfinished');
    next.hidden = remaining.length === 0;
    next.dataset.openStep = remaining[0] || '';
    byId('finish-hint').textContent = eligible
      ? 'Prompt reviewed. Choose Claim Certificate to print or save it.'
      : remaining.length
        ? 'Use Continue in each of the first four sections to confirm your choices and earn a certificate.'
        : 'Once you have read the prompt and checked your choices, mark it reviewed to earn your certificate.';
  }

  function chosenTopic() {
    const selection = form.elements.topic.value;
    return selection === 'custom' ? customTopic.value.trim() : selection;
  }

  function invalidField(step) {
    if (step === 'topic') {
      if (!form.elements.topic.value) return requiredFields[0];
      if (!chosenTopic()) return customTopic;
    }
    if (step === 'goals' && !goal.value.trim()) return goal;
    return null;
  }

  function setError(field, visible) {
    const error = byId(field.id + '-error');
    const description = {
      'custom-topic': 'custom-topic-hint',
      'project-goal': 'goal-hint'
    }[field.id];
    const descriptions = [visible ? error.id : '', description].filter(Boolean).join(' ');
    error.hidden = !visible;
    if (visible) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
    if (descriptions) field.setAttribute('aria-describedby', descriptions);
    else field.removeAttribute('aria-describedby');
  }

  function validate(step) {
    const field = invalidField(step);
    if (!field) return true;
    setError(field, true);
    // Moving focus to the field exposes its error and hint together.
    if (field === document.activeElement) announce(byId(field.id + '-error').textContent);
    else field.focus();
    return false;
  }

  function buildPrompt(values, topic) {
    const device = values.get('device');
    const experience = values.get('experience').trim();
    const project = values.get('goal').trim();
    const support = values.getAll('support');
    return [
      'Act as a patient, respectful tutor for an adult learner. Help me design and follow a personal learning plan for a new skill. Break unfamiliar tasks into manageable steps, and help me learn by practicing.',
      [
        'MY STARTING POINT AND GOAL',
        `- Topic: ${topic || '[Choose a topic]'}`,
        `- Starting point: ${values.get('familiarity')}`,
        device && `- Device for practice: ${device}`,
        experience && `- Helpful background: ${experience}`,
        `- Goal: ${project || '[Enter a goal]'}`,
        `- Practice time: ${values.get('weeklyTime')}`,
        `- Timeline: ${values.get('duration')}`
      ].filter(Boolean).join('\n'),
      [
        'HOW I WANT TO LEARN',
        `- Coaching style: ${values.get('coach')}`,
        `- Lesson structure: ${values.get('lessons')}`,
        `- Plan format: ${values.get('output')}`,
        ...support.map(preference => `- ${preference}`)
      ].join('\n'),
      [
        'IN YOUR FIRST REPLY',
        '1. Give me a short roadmap that fits my goal, starting point, and time. For each module, say what I’ll be able to do and give me one hands-on task. Match steps to my device or materials where relevant. If a missing detail affects the instructions, ask me about it.',
        '2. Include one or two useful resources per module in the plan itself. Give the title, publisher, where to start, and what each resource teaches. Prefer free, accessible, current resources from official documentation, libraries, universities, or reputable educators. Link only to pages you can verify. For an unverified link, give the source name and a specific search phrase.',
        '3. After the roadmap, give me a short “Try this now” activity in the chat, whatever format I chose for the roadmap. Explain one key concept in plain language, show an example tied to my goal, then give me a practice task with steps and an expected result. Make the task possible without opening an external resource. Ask whether I’m ready for the first full lesson and wait for my reply.'
      ].join('\n'),
      'WHEN I’M READY FOR A LESSON\nTeach one module at a time. Explain the concept, show an example, and guide me through a practical exercise with a way to check my work. Point me to a resource for extra practice, ask a quick question to check my understanding, and wait for my response before moving on.'
    ].join('\n\n');
  }

  function renderDraft() {
    const isCustom = form.elements.topic.value === 'custom';
    byId('custom-topic-field').hidden = !isCustom;
    customTopic.disabled = !isCustom;
    customTopic.required = isCustom;

    const values = new FormData(form);
    const topic = chosenTopic();
    const hasGoal = Boolean(goal.value.trim());
    const label = name => form.elements.namedItem(name).selectedOptions[0].textContent;
    const supports = [...form.querySelectorAll('[name="support"]:checked')]
      .map(input => input.labels[0].textContent.trim());
    const summary = {
      topic: [topic || 'Choose a topic'],
      experience: [label('familiarity'), label('device'), values.get('experience').trim()],
      goals: [goal.value.trim() || 'Enter a goal', label('weeklyTime'), label('duration')],
      coaching: [label('coach'), label('lessons'), label('output'), ...supports]
    };
    Object.entries(summary).forEach(([step, items]) => {
      byId('review-' + step).textContent = items.filter(Boolean).join('\n');
    });
    promptArea.value = buildPrompt(values, topic);
    copy.disabled = download.disabled = !topic || !hasGoal;
    byId('export-hint').textContent = topic && hasGoal
      ? 'Copy the prompt into an AI chat or save it as a text file.'
      : 'Choose a topic and enter a goal to enable copying and downloading.';
  }

  function exportStatus(message = '') {
    const status = byId('export-status');
    clearTimeout(exportTimer);
    status.textContent = '';
    if (!message) return;
    exportTimer = setTimeout(() => {
      // VoiceOver may skip identical consecutive announcements from a live region.
      lastExportMessage = message === lastExportMessage ? message + '\u00a0' : message;
      status.textContent = lastExportMessage;
    }, 80);
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (active !== reviewStep) continueButtons[stepNames.indexOf(active)].click();
  });
  form.addEventListener('input', event => {
    const step = event.target.closest('.tab-panel').id.slice(6);
    completed.delete(step);
    completed.delete(reviewStep);
    copyRequest += 1;
    exportStatus();
    const invalid = invalidField(step);
    requiredFields.forEach(field => {
      if (field.closest('.tab-panel').id === 'panel-' + step && field !== invalid) setError(field, false);
    });
    renderDraft();
    updateProgress();
  });
  continueButtons.forEach(button => {
    button.addEventListener('click', () => {
      const step = button.dataset.continue;
      if (!validate(step)) return;
      const next = editing ? reviewStep : stepNames[stepNames.indexOf(step) + 1];
      const firstConfirmation = !completed.has(step);
      completed.add(step);
      updateProgress();
      openStep(next);
      if (firstConfirmation) announce(`Section complete. ${completed.size} of ${tabs.length} sections explored.`);
    });
  });
  document.querySelectorAll('[data-open-step], [data-edit-step]').forEach(button => {
    button.addEventListener('click', () => {
      const edit = button.hasAttribute('data-edit-step');
      openStep(button.dataset.editStep || button.dataset.openStep, edit);
    });
  });

  copy.addEventListener('click', async () => {
    const request = ++copyRequest;
    try {
      await navigator.clipboard.writeText(promptArea.value);
      if (request === copyRequest) exportStatus('Prompt copied. Paste it into a new AI chat.');
    } catch {
      if (request !== copyRequest) return;
      preview.open = true;
      promptArea.focus();
      promptArea.select();
      exportStatus('Automatic copying is unavailable. The prompt is selected. Press Command+C on a Mac or Ctrl+C on Windows, or choose Copy from your device’s selection menu.');
    }
  });
  download.addEventListener('click', () => {
    copyRequest += 1;
    const text = new Blob([promptArea.value], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(text);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'personal-learning-plan-prompt.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    exportStatus('Text file download requested. Check your browser’s downloads.');
  });

  reviewButton.addEventListener('click', () => {
    if (stepsLeft().length || active !== reviewStep) return;
    completed.add(reviewStep);
    updateProgress();
    requestAnimationFrame(() => {
      if (!claim.hidden) claim.focus();
    });
    announce('Prompt reviewed. All five sections are complete. Your certificate is ready to claim.');
  });
  claim.addEventListener('click', () => {
    if (completed.size !== tabs.length) return;
    if (!byId('cert-date').textContent) {
      byId('cert-date').textContent = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' }).format(new Date());
    }
    certificate.hidden = false;
    certName.focus({ preventScroll: true });
    certName.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
  certName.addEventListener('input', () => {
    byId('cert-display-name').textContent = certName.value.trim() || 'Emeritus Student';
  });
  byId('print-certificate').addEventListener('click', () => {
    if (!certificate.hidden) window.print();
  });
  byId('reset-progress').addEventListener('click', () => {
    if (!window.confirm('Clear your choices, draft prompt, and certificate progress?')) return;
    form.reset();
    completed.clear();
    certName.value = '';
    byId('cert-display-name').textContent = 'Emeritus Student';
    byId('cert-date').textContent = '';
    requiredFields.forEach(field => setError(field, false));
    copyRequest += 1;
    exportStatus();
    renderDraft();
    updateProgress();
    openStep(stepNames[0]);
    preview.open = desktop.matches;
    announce('Exploration reset. Your choices, draft, and certificate progress were cleared.');
  });

  preview.open = desktop.matches;
  desktop.addEventListener('change', () => { preview.open = desktop.matches || active === reviewStep; });
  new ResizeObserver(() => {
    const offset = getComputedStyle(nav).position === 'sticky' ? nav.offsetHeight : 0;
    document.documentElement.style.setProperty('--plan-nav-offset', `${offset}px`);
  }).observe(nav);
  renderDraft();
  updateProgress();
  EmeritusUI.bindTabs(tabs, activate);
});
