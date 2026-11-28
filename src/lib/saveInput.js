import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

export async function saveSubmission(name, message) {
  const { data, error } = await supabase
    .from('submissions')
    .insert([{ name, message }])
    .select();

  if (error) {
    console.error('Insert failed:', error.message);
    return { ok: false, error };
  }

  return { ok: true, data };
}

import { saveSubmission } from './saveInput.js';

const form = document.getElementById('submission-form');
const submitBtn = document.getElementById('submit-btn');
const statusEl = document.getElementById('status-message');

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const formData = {
    name: form.name.value.trim(),
    message: form.message.value.trim(),
  };

  submitBtn.disabled = true;
  statusEl.textContent = 'Saving...';
  statusEl.style.color = 'inherit';

  const result = await saveSubmission(formData.name, formData.message);

  submitBtn.disabled = false;

  if (result.ok) {
    statusEl.textContent = 'Saved successfully! Your entry has been recorded.';
    statusEl.style.color = 'green';
    form.reset();
  } else {
    statusEl.textContent = `Could not save: ${result.error?.message || 'Unexpected error.'}`;
    statusEl.style.color = 'crimson';
  }
});