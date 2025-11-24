// public/app.js
/* Keep your existing API wiring — minimalized for demo */
const apiBase = '/api';
let token = localStorage.getItem('token') || null;
let uid = localStorage.getItem('uid') || null;

function setAuthUI(t,u,email){
  token = t; uid = u;
  const authBox = document.getElementById('authBox');
  const appsBox = document.getElementById('appsBox');
  const userBadge = document.getElementById('userBadge');
  const logoutBtn = document.getElementById('logout');

  if(t){
    localStorage.setItem('token',t); localStorage.setItem('uid',u); localStorage.setItem('email', email || '');
    authBox.style.display = 'none';
    appsBox.style.display = '';
    userBadge.style.display = '';
    userBadge.innerText = email || '';
    logoutBtn.style.display = '';
    loadApps();
  } else {
    localStorage.removeItem('token'); localStorage.removeItem('uid'); localStorage.removeItem('email');
    authBox.style.display = '';
    appsBox.style.display = 'none';
    userBadge.style.display = 'none';
    logoutBtn.style.display = 'none';
    document.getElementById('list').innerHTML = '';
  }
}

async function api(path, method='GET', body=null){
  const headers = {'Content-Type':'application/json'};
  if(token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(apiBase + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text().catch(()=> '');
  let data = null;
  try{ data = text ? JSON.parse(text) : null; } catch(e){ data = text; }
  if(!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
  return data;
}

document.getElementById('signup').addEventListener('click', async ()=>{
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  if(!email || !password) return alert('Provide email & password');
  try { const res = await api('/signup','POST',{email,password}); setAuthUI(res.token,res.uid,res.email||email); }
  catch(e){ alert('Signup error: '+e.message); }
});

document.getElementById('login').addEventListener('click', async ()=>{
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  if(!email || !password) return alert('Provide email & password');
  try { const res = await api('/login','POST',{email,password}); setAuthUI(res.token,res.uid,res.email||email); }
  catch(e){ alert('Login error: '+e.message); }
});

document.getElementById('logout').addEventListener('click', ()=>{ setAuthUI(null); alert('Logged out'); });

document.getElementById('newBtn').addEventListener('click', ()=>{ document.getElementById('createArea').style.display = ''; window.scrollTo({top:0,behavior:'smooth'}); });
document.getElementById('cancelNew').addEventListener('click', ()=>{ document.getElementById('createArea').style.display = 'none'; });

document.getElementById('createApp').addEventListener('click', async ()=>{
  const company = document.getElementById('company').value.trim();
  const role = document.getElementById('role').value.trim();
  const status = document.getElementById('status').value;
  const appliedDate = document.getElementById('appliedDate').value;
  const notes = document.getElementById('notes').value;
  if(!company||!role) return alert('Company and role required');
  try{ await api('/apps','POST',{company,role,status,appliedDate,notes}); document.getElementById('company').value='';document.getElementById('role').value='';document.getElementById('appliedDate').value='';document.getElementById('notes').value='';document.getElementById('createArea').style.display='none'; loadApps(); }
  catch(e){ alert('Create error: '+e.message); }
});

async function loadApps(){
  const list = document.getElementById('list'); list.innerHTML = '<div class="empty muted">Loading…</div>';
  try{
    const items = await api('/apps','GET');
    if(!items || items.length === 0){ list.innerHTML = '<div class="empty muted">No applications yet. Click + New to add one.</div>'; document.getElementById('appsCount').innerText = '0 applications'; return; }
    document.getElementById('appsCount').innerText = items.length + (items.length===1?' application':' applications');
    list.innerHTML = '';
    items.forEach(it=>{
      const card = document.createElement('div'); card.className = 'app-card';
      const applied = it.appliedDate || (it.createdAt ? it.createdAt.split('T')[0] : '');
      card.innerHTML = `
        <div class="left">
          <div class="company">${escapeHtml(it.company)}</div>
          <div class="role">${escapeHtml(it.role)}</div>
          <div class="meta">Status: <strong>${escapeHtml(it.status)}</strong> · Applied: ${escapeHtml(applied)}</div>
          <div class="notes">${escapeHtml(it.notes||'')}</div>
        </div>
        <div class="right">
          <button class="btn tiny outline edit" data-id="${it.id}">Edit</button>
          <button class="btn tiny danger delete" data-id="${it.id}">Delete</button>
        </div>
      `;
      list.appendChild(card);
    });

    document.querySelectorAll('.delete').forEach(b => b.onclick = async (e)=>{
      if(!confirm('Delete this application?')) return;
      try{ await api('/apps/'+e.target.dataset.id,'DELETE'); loadApps(); } catch(err){ alert('Delete error: '+err.message); }
    });
    document.querySelectorAll('.edit').forEach(b => b.onclick = async (e)=>{
      try{
        const item = await api('/apps/'+e.target.dataset.id,'GET');
        const newStatus = prompt('Status', item.status) || item.status;
        const newNotes = prompt('Notes', item.notes||'') || item.notes;
        await api('/apps/'+e.target.dataset.id,'PUT',{status:newStatus,notes:newNotes});
        loadApps();
      } catch(err){ alert('Edit error: '+err.message); }
    });

  } catch(err){
    list.innerHTML = '<div class="empty muted">Failed to load items.</div>';
    console.error(err);
  }
}

function escapeHtml(s=''){ return String(s).replace(/[&<>"']/g, (m)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }

if(localStorage.getItem('token')){ setAuthUI(localStorage.getItem('token'), localStorage.getItem('uid'), localStorage.getItem('email')||''); }
