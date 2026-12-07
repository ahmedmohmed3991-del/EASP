const form=document.querySelector('form'), activate=document.querySelector('#activate'), status=document.querySelector('[role=status]');
async function load(body){
  try {
    const id=new URLSearchParams(location.search).get('app');
    const r=await fetch('/api/v1/gateway/protected-records/'+encodeURIComponent(id),{method:body?'POST':'GET',headers:{Authorization:'Bearer '+localStorage.getItem('easp_jwt_token'),'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
    if(!r.ok) throw Error((await r.json()).error || 'Request failed.');
    const data=await r.json();
    document.querySelector('#scope').textContent=data.name;
    document.querySelector('output').textContent=data.mode+' · '+data.count+' records';
    form.hidden=data.count>0;
    activate.hidden=data.mode!=='Simulating';
    status.textContent=data.count ? (data.exemptOrders?'Explicit order references are allowed.':'All registered matches are protected.'):'';
  }catch(error){status.textContent=error.message;}
}
form.onsubmit=async event=>{event.preventDefault();await load({operation:'import',csv:await form.querySelector('[type=file]').files[0].text(),exemptOrders:document.querySelector('#orders').checked});};
activate.onclick=()=>{if(confirm('Apply protection to support requests?'))load({operation:'activate'});};
load();
