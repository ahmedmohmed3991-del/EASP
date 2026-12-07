const id = new URLSearchParams(location.search).get('app');
const action = document.querySelector('#action');
const refresh = document.querySelector('#refresh');
const status = document.querySelector('[role=status]');
let revision = 0;
async function load(operation) {
  action.disabled = refresh.disabled = true;
  try {
    const res = await fetch('/api/v1/gateway/support-simulation/' + encodeURIComponent(id), {
      method:operation ? 'POST':'GET', headers:{Authorization:'Bearer ' + localStorage.getItem('easp_jwt_token'),'Content-Type':'application/json'},
      body:operation && JSON.stringify({operation,revision}), cache:'no-store'
    });
    if (!res.ok) throw Error('Unable to load or update this policy. Check access and refresh.');
    const data = await res.json();
    document.querySelector('#app').textContent = 'Application · ' + data.application;
    document.querySelector('#mode').textContent = data.mode;
    const tbody = document.querySelector('tbody');
    tbody.replaceChildren();
    let changed = 0, total = 0;
    for (const {_id: group,count} of data.groups) {
      const row = tbody.insertRow();
      for (const item of [group.actual,group.predicted,group.reason,count]) row.insertCell().textContent = item;
      total += count;
      if (group.actual !== group.predicted) changed += count;
    }
    document.querySelector('output').textContent = changed + ' of ' + total + ' decisions would change';
    revision = data.revision;
    const history = document.querySelector('#history');
    history.replaceChildren();
    for (const event of [...data.history].reverse()) {
      const row = history.insertRow();
      const changes = {start:'Started simulation', activate:'Activated', rollback:'Restored version ' + event.restoredVersion};
      for (const cell of [event.version, changes[event.operation], event.actor, new Date(event.at).toISOString(), event.active ? 'Active' : 'Simulating']) {
        row.insertCell().textContent = cell;
      }
    }
    action.hidden = false;
    action.textContent = data.mode === 'Draft' ? 'Start simulation' : data.mode === 'Active' ? 'Rollback' : 'Activate policy';
    action.disabled = data.mode === 'Simulating' && !total;
    action.onclick = () => {
      if (data.mode === 'Draft') load('start');
      else if (data.mode === 'Active') { if (confirm('Restore the previous enforcement mode?')) load('rollback'); }
      else if (confirm('Enforce this policy for this application?')) load('activate');
    };
    status.textContent = '';
  } catch (error) { status.textContent = error.message; } finally { refresh.disabled = false; }
}
refresh.onclick = () => load();
load();
