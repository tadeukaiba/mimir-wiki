export type LoginFields = {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  state: string;
  resource: string;
  scopes: string;
};

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Server-rendered login page: password + TOTP, no JavaScript, readable at 390 px. */
export function renderLoginPage(
  fields: LoginFields,
  opts: { error?: string; clientName?: string } = {},
): string {
  const hidden = (Object.keys(fields) as (keyof LoginFields)[])
    .map((k) => `<input type="hidden" name="${k}" value="${escapeHtml(fields[k])}">`)
    .join('\n      ');
  const who = opts.clientName
    ? `<p class="sub">${escapeHtml(opts.clientName)} wants access to ${escapeHtml(fields.resource)}</p>`
    : `<p class="sub">Access to ${escapeHtml(fields.resource)}</p>`;
  const error = opts.error ? `<p class="err" role="alert">${escapeHtml(opts.error)}</p>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Sign in</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
    font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f4f2;color:#1d1d1b}
  main{width:100%;max-width:360px;padding:28px 24px;margin:16px;background:#fff;border-radius:12px;
    box-shadow:0 1px 3px rgba(0,0,0,.08)}
  h1{font-size:20px;margin:0 0 4px}
  .sub{margin:0 0 20px;color:#5f5f5a;font-size:14px;overflow-wrap:anywhere}
  label{display:block;font-size:14px;font-weight:600;margin:14px 0 6px}
  input[type=password],input[type=text]{width:100%;padding:12px;font-size:16px;border:1px solid #c9c9c4;border-radius:8px}
  input:focus{outline:2px solid #2f5d50;outline-offset:1px}
  button{width:100%;margin-top:22px;padding:12px;font-size:16px;font-weight:600;color:#fff;background:#2f5d50;
    border:0;border-radius:8px;cursor:pointer}
  .err{margin:0 0 8px;padding:10px 12px;border-radius:8px;background:#fdecea;color:#8a1c12;font-size:14px}
</style>
</head>
<body>
<main>
  <h1>Sign in</h1>
  ${who}
  ${error}
  <form method="post" action="/login">
      ${hidden}
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
    <label for="totp">Authenticator code</label>
    <input id="totp" name="totp" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required>
    <button type="submit">Sign in</button>
  </form>
</main>
</body>
</html>`;
}
