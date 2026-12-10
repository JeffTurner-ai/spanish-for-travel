// Never forward provider error messages: they may contain credential fragments.
export async function voiceFailure(response) {
  let details;
  try { details = (await response.json()).error; } catch { /* Non-JSON upstream error. */ }
  const code = details?.code;
  const billing = {
    credit_balance_exhausted: 'Your OpenAI API account has no credits remaining. Add credits in OpenAI API billing, allow a few minutes for the balance to update, then try again. Your ChatGPT subscription does not fund API use.',
    insufficient_quota: 'Your OpenAI API account has no available quota. Check its API credit balance and billing limits, then try again after access is restored. Your ChatGPT subscription does not fund API use.',
    organization_spend_limit_exceeded: 'Your OpenAI organization has reached its spending limit. Review the limit in the OpenAI API settings before trying again.',
    project_spend_limit_exceeded: 'Your OpenAI project has reached its spending limit. Review the project limit in the OpenAI API settings before trying again.',
    api_key_spend_limit_exceeded: 'This OpenAI API key has reached its spending limit. Review the key limit in OpenAI API settings, or wait for its limit to reset.',
    organization_usage_limit_exceeded: 'Your OpenAI organization has reached its approved usage limit. Check the OpenAI API limits page before trying again.',
  };
  if (response.status === 429) {
    if (billing[code]) return { status: 503, code, message: billing[code] };
    if (details?.type === 'insufficient_quota') return { status: 503, code: 'insufficient_quota', message: billing.insufficient_quota };
    if (code === 'rate_limit_exceeded' || code === 'slow_down' || details?.type === 'rate_limit_error') return { status: 429, code: 'rate_limit', message: 'OpenAI is temporarily limiting voice requests. Wait a minute before trying again. If it continues, check the voice model limits in your OpenAI API project.' };
    return { status: 429, code: 'unclassified_429', message: 'OpenAI declined the voice request because of a billing, quota or rate limit. Check your API credit balance and limits. If both are available, wait a minute and try again.' };
  }
  if (response.status === 401) return { status: 503, code: 'authentication', message: 'OpenAI did not accept the API key. Check OPENAI_API_KEY in the app’s Render settings; do not share it in chat.' };
  if ([403, 404].includes(response.status)) return { status: 503, code: 'access', message: 'The OpenAI API project cannot access this voice model. Check model availability and key permissions in your OpenAI account.' };
  return { status: 502, code: 'upstream_error', message: 'The voice service could not complete the connection. Please try again shortly. If it continues, the app’s voice configuration needs checking.' };
}
