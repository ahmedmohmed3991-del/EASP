const form = document.querySelector('form');
const secret = document.querySelector('output');
const status = document.querySelector('[role=status]');
async function api(path, body) {
  const response = await fetch('/api/v1/gateway/applications' + path, {
    method: body ? 'POST' : 'GET', headers: {'Content-Type':'application/json', Authorization:'Bearer ' + localStorage.getItem('easp_jwt_token')},
    body: body && JSON.stringify(body), cache:'no-store'
  });
  if (!response.ok) throw Error('Request failed. Check administrator access and refresh the list.');
  return response.json();
}
async function change(path, body) {
  secret.textContent = '';
  try {
    const result = await api(path, body);
    secret.textContent = result.key || '';
    status.textContent = result.key ? 'Copy the key to your application server now. It is shown once.' : 'تم Revoke access.';
    await refresh();
  } catch (error) { status.textContent = error.message; }
}
async function refresh() {
  const list = document.querySelector('ul');
  const rows = await api('');
  list.replaceChildren();
  for (const app of rows) {
    const row = document.createElement('li');
    row.textContent = [app.name, app._id, app.revoked ? 'Revoked' : 'Approved', 'Version ' + app.version].join(' · ');
    for (const [action,label] of [['rotate','Rotate key'],['revoke','Revoke access']]) {
      const button = document.createElement('button');
      button.textContent = label;
      button.disabled = app.revoked;
      button.onclick = () => { if (confirm(label + ' — ' + app.name + '؟')) change('/' + app._id + '/' + action, {version:app.version}); };
      row.append(button);
    }
    if (!app.revoked) {
      const link = document.createElement('a');
      link.href = '/support-simulation.html?app=' + encodeURIComponent(app._id);
      link.textContent = 'Policy simulation';
      row.append(link, ' · ');
      const records = document.createElement('a');
      records.href = '/protected-records.html?app=' + encodeURIComponent(app._id);
      records.textContent = 'Protected Records';
      row.append(records);
    }
    list.append(row);
  }
}
form.onsubmit = event => { event.preventDefault(); change('', {name:form.querySelector('input').value}); };
refresh().catch(error => {status.textContent = error.message;});
