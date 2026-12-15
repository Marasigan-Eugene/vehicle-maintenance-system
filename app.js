(() => {
  const cfg = window.VMMS_CONFIG || {};
  const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes('YOUR-PROJECT') && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes('YOUR_');
  const $ = id => document.getElementById(id);
  const today = new Date(); today.setHours(0,0,0,0);
  let db = null, currentUser = null, profile = null, vehicles = [], records = [], notices = [], incidents = [], offices = [], vehicleDocuments = [];
  const DOCUMENT_BUCKET = 'vehicle-documents';
  const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;
  const money = n => new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP',maximumFractionDigits:2}).format(Number(n||0));
  const dateFmt = d => d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-PH',{year:'numeric',month:'short',day:'numeric'}) : '—';
  const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const setMessage = (id,msg,isError=false) => { const el=$(id); el.textContent=msg; el.className=isError?'message error':'message success'; };
  const flash = (msg,error=false) => { $('globalMessage').textContent=msg; $('globalMessage').className=`global-message show ${error?'error':''}`; setTimeout(()=>$('globalMessage').classList.remove('show'),4500); };
  const dueState = v => { if(!v.next_pms_date) return null; const d=new Date(`${v.next_pms_date}T00:00:00`); const days=Math.ceil((d-today)/86400000); if(days<0)return {label:`Overdue ${Math.abs(days)} day(s)`,kind:'danger',days}; if(days<=7)return {label:days===0?'Due today':`Due in ${days} day(s)`,kind:'danger',days}; if(days<=30)return {label:`Due in ${days} day(s)`,kind:'warning',days}; return null; };
  function showApp(){ $('authView').classList.add('hidden'); $('appView').classList.remove('hidden'); $('userName').textContent=profile?.full_name||currentUser.email; $('userRole').textContent=profile?.role||'Employee'; $('userInitial').textContent=(profile?.full_name||currentUser.email).charAt(0).toUpperCase(); $('todayLabel').textContent=new Date().toLocaleDateString('en-PH',{weekday:'short',month:'short',day:'numeric',year:'numeric'}); }
  function showAuth(){ $('appView').classList.add('hidden'); $('authView').classList.remove('hidden'); }
  async function loadProfile(){ const {data,error}=await db.from('profiles').select('*').eq('id',currentUser.id).single(); if(error) throw error; profile=data; }
  async function loadData(){
    const [v,r,n,i,o,d]=await Promise.all([
      db.from('vehicles').select('*').order('created_at',{ascending:false}),
      db.from('maintenance_records').select('*, vehicles(vehicle_name,plate_number)').order('service_date',{ascending:false}),
      db.from('notifications').select('*').order('created_at',{ascending:false}),
      db.from('incident_records').select('*, vehicles(vehicle_name,plate_number)').order('incident_date',{ascending:false}),
      db.from('offices').select('id,name').order('name',{ascending:true}),
      db.from('vehicle_documents').select('*').order('uploaded_at',{ascending:false})
    ]);
    if(v.error)throw v.error;if(r.error)throw r.error;if(n.error)throw n.error;if(o.error)throw o.error;if(d.error)throw d.error;
    if(i.error && i.error.code!=='42P01')throw i.error;
    vehicles=v.data||[];records=r.data||[];notices=n.data||[];incidents=i.data||[];vehicleDocuments=d.data||[];offices=(o.data||[]).sort((a,b)=>Number((a.name.match(/\d+/)||[0])[0])-Number((b.name.match(/\d+/)||[0])[0]));renderAll();
  }
  function renderAll(){ renderDashboard();renderVehicles();renderMaintenance();renderIncidents();renderNotifications();populateVehicleSelect(); }
  function renderDashboard(){
    const operational=vehicles.filter(v=>v.status==='Operational').length, servicing=vehicles.filter(v=>v.status==='Under Maintenance').length, due=vehicles.filter(v=>dueState(v)).length;
    $('totalVehicles').textContent=vehicles.length;$('operationalVehicles').textContent=operational;$('maintenanceVehicles').textContent=servicing;$('dueVehicles').textContent=due;
    const alertVehicles=vehicles.filter(v=>dueState(v)).sort((a,b)=>dueState(a).days-dueState(b).days);
    $('dashboardAlerts').innerHTML=alertVehicles.length?table(['Vehicle','Next PMS','Reminder'],alertVehicles.slice(0,6).map(v=>[`${esc(v.vehicle_name)}<small>${esc(v.plate_number)}</small>`,dateFmt(v.next_pms_date),`<span class="pill ${dueState(v).kind}">${dueState(v).label}</span>`])):'<p class="empty">No upcoming maintenance within the next 30 days.</p>';
    $('recentVehicles').innerHTML=vehicles.length?vehicles.slice(0,5).map(v=>`<div class="recent-item"><div class="vehicle-icon">▣</div><div><strong>${esc(v.vehicle_name)}</strong><span>${esc(v.brand)} ${esc(v.model)} · ${esc(v.plate_number)}</span></div><span class="pill ${statusClass(v.status)}">${esc(v.status)}</span></div>`).join(''):'<p class="empty">No vehicles registered yet.</p>';
    renderOfficeGroups();
    $('alertCount').textContent=notices.filter(n=>!n.is_read).length||vehicles.filter(v=>dueState(v)).length;
  }
  function renderOfficeGroups(){
    const host=$('officeGroups');
    if(!host)return;
    if(!offices.length){host.innerHTML='<p class="empty">No offices were found. Check the offices table in Supabase.</p>';return;}
    const cards=offices.map(office=>{
      const assigned=vehicles.filter(v=>v.office_id===office.id);
      const operationalCount=assigned.filter(v=>v.status==='Operational').length;
      const maintenanceCount=assigned.filter(v=>v.status==='Under Maintenance').length;
      const nonOperationalCount=assigned.filter(v=>v.status==='Non-operational').length;
      const rows=assigned.length?assigned.map(v=>`<div class="office-vehicle"><div class="office-vehicle-main"><strong>${esc(v.vehicle_name)}</strong><span>${esc(v.brand)} ${esc(v.model)} · ${esc(v.plate_number)}</span></div><span class="pill ${statusClass(v.status)}">${esc(v.status)}</span><button type="button" class="table-action" data-edit-vehicle="${v.id}">Edit</button></div>`).join(''):'<p class="office-empty">No vehicles assigned to this office yet.</p>';
      return `<details class="office-card"><summary class="office-summary"><div class="office-title"><strong>${esc(office.name)}</strong><span>${assigned.length} vehicle${assigned.length===1?'':'s'}</span></div><div class="office-counts"><span class="office-count operational-count">${operationalCount} Operational</span><span class="office-count maintenance-count">${maintenanceCount} Under maintenance</span><span class="office-count inactive-count">${nonOperationalCount} Non-operational</span></div><span class="office-chevron" aria-hidden="true">⌄</span></summary><div class="office-vehicle-list">${rows}</div></details>`;
    }).join('');
    const unassigned=vehicles.filter(v=>!v.office_id);
    const unassignedCard=unassigned.length?`<details class="office-card unassigned-card"><summary class="office-summary"><div class="office-title"><strong>Unassigned</strong><span>${unassigned.length} vehicle${unassigned.length===1?'':'s'}</span></div><div class="office-counts"><span class="office-count">Needs office assignment</span></div><span class="office-chevron" aria-hidden="true">⌄</span></summary><div class="office-vehicle-list">${unassigned.map(v=>`<div class="office-vehicle"><div class="office-vehicle-main"><strong>${esc(v.vehicle_name)}</strong><span>${esc(v.brand)} ${esc(v.model)} · ${esc(v.plate_number)}</span></div><span class="pill ${statusClass(v.status)}">${esc(v.status)}</span><button type="button" class="table-action" data-edit-vehicle="${v.id}">Assign office</button></div>`).join('')}</div></details>`:'';
    host.innerHTML=cards+unassignedCard;
  }

  function table(headers,rows){return `<table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;}
  function statusClass(s){return s==='Operational'?'success':s==='Under Maintenance'?'warning':'danger';}
  function renderVehicles(){
    const q=($('vehicleSearch')?.value||'').toLowerCase(),st=$('vehicleStatusFilter')?.value||'';
    const list=vehicles.filter(v=>`${v.vehicle_name} ${v.plate_number} ${v.brand} ${v.model} ${v.registration_number||''}`.toLowerCase().includes(q)&&(!st||v.status===st));
    $('vehicleTable').innerHTML=list.length?table(['Vehicle','Brand / model','Year','Acquired','Registration expiry','Last PMS','Next PMS','Status','Actions'],list.map(v=>[
      `<strong>${esc(v.vehicle_name)}</strong><small>${esc(v.plate_number)}</small>`,`${esc(v.brand)} ${esc(v.model)}`,esc(v.year),dateFmt(v.date_acquired),
      `${esc(v.registration_number||'—')}<small>${dateFmt(v.registration_expiration_date)}</small>`,dateFmt(v.last_pms_date),
      `${dateFmt(v.next_pms_date)}${dueState(v)?`<small class="${dueState(v).kind}-text">${dueState(v).label}</small>`:''}`,
      `<span class="pill ${statusClass(v.status)}">${esc(v.status)}</span>`,`<button class="table-action" data-edit-vehicle="${v.id}">Edit</button>`
    ])).replace(/<table>/,'<table class="data-table">'):'<p class="empty">No matching vehicles. Add your first vehicle to get started.</p>';
  }
  function renderMaintenance(){
    const q=($('maintenanceSearch')?.value||'').toLowerCase();
    const list=records.filter(r=>`${r.vehicles?.vehicle_name||''} ${r.vehicles?.plate_number||''} ${r.description||''} ${r.maintenance_type||''}`.toLowerCase().includes(q));
    $('maintenanceTable').innerHTML=list.length?table(['Service date','Vehicle','Type','Description','Cost','Status'],list.map(r=>[dateFmt(r.service_date),`<strong>${esc(r.vehicles?.vehicle_name||'Vehicle')}</strong><small>${esc(r.vehicles?.plate_number||'')}</small>`,esc(r.maintenance_type),esc(r.description),money(r.cost),`<span class="pill ${r.status==='Completed'?'success':r.status==='Pending'?'warning':'info'}">${esc(r.status)}</span>`])).replace(/<table>/,'<table class="data-table">'):'<p class="empty">No maintenance records found.</p>';
  }
  function renderIncidents(){
    const q=($('incidentSearch')?.value||'').toLowerCase(),st=$('incidentStatusFilter')?.value||'';
    const list=incidents.filter(r=>`${r.vehicles?.vehicle_name||''} ${r.vehicles?.plate_number||''} ${r.incident_type||''} ${r.location||''} ${r.description||''}`.toLowerCase().includes(q)&&(!st||r.status===st));
    $('incidentTable').innerHTML=list.length?table(['Date','Vehicle','Incident','Location','Actual cost','Status','Actions'],list.map(r=>[
      dateFmt(r.incident_date),`<strong>${esc(r.vehicles?.vehicle_name||'Vehicle')}</strong><small>${esc(r.vehicles?.plate_number||'')}</small>`,
      esc(r.incident_type),esc(r.location||'—'),money(r.actual_cost),
      `<span class="pill ${r.status==='Resolved'?'success':r.status==='Under Investigation'?'warning':'danger'}">${esc(r.status)}</span>`,
      `<button class="table-action" data-edit-incident="${r.id}">Edit</button>`
    ])).replace(/<table>/,'<table class="data-table">'):'<p class="empty">No incident records found.</p>';
  }
  function renderNotifications(){
    const generated=vehicles.filter(v=>dueState(v)).map(v=>({id:`due-${v.id}`,title:`${v.vehicle_name} — ${dueState(v).label}`,body:`${v.brand} ${v.model} (${v.plate_number}). Next PMS date: ${dateFmt(v.next_pms_date)}.`,created_at:new Date().toISOString(),is_read:false,kind:dueState(v).kind}));
    const all=[...generated,...notices];
    $('notificationList').innerHTML=all.length?all.map(n=>`<article class="notification ${n.is_read?'read':''}"><span class="notice-dot ${n.kind||'info'}"></span><div><strong>${esc(n.title)}</strong><p>${esc(n.body||'')}</p><small>${dateFmt((n.created_at||'').slice(0,10))}</small></div></article>`).join(''):'<div class="panel"><p class="empty">You are all caught up. No maintenance alerts.</p></div>';
  }
  function populateVehicleSelect(){
    const select=$('mVehicle'),incidentSelect=$('iVehicle'),old=select.value,oldI=incidentSelect.value;
    const options='<option value="">Select vehicle</option>'+vehicles.map(v=>`<option value="${v.id}">${esc(v.vehicle_name)} — ${esc(v.plate_number)}</option>`).join('');
    select.innerHTML=options;incidentSelect.innerHTML=options;if(old)select.value=old;if(oldI)incidentSelect.value=oldI;
    populateOfficeSelect();
  }
  function populateOfficeSelect(){
    const select=$('vOffice');
    if(!select)return;
    const selected=select.value;
    select.innerHTML='<option value="">Select office</option>'+offices.map(o=>`<option value="${o.id}">${esc(o.name)}</option>`).join('');
    if(selected)select.value=selected;
  }
  function go(page){
    document.querySelectorAll('.page').forEach(p=>p.classList.add('hidden'));$(`${page}Page`).classList.remove('hidden');
    document.querySelectorAll('.nav-link').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
    const names={dashboard:'Dashboard',vehicles:'Vehicle inventory',maintenance:'Maintenance records',incidents:'Incident history',notifications:'Notifications',reports:'Reports & export'};
    $('pageTitle').textContent=names[page];$('breadcrumb').textContent=names[page].toUpperCase();
  }
  async function login(e){
    e.preventDefault();if(!configured){setMessage('authMessage','Add your Supabase URL and public anon key in config.js first.',true);return;}
    const {data,error}=await db.auth.signInWithPassword({email:$('loginEmail').value,password:$('loginPassword').value});
    if(error){setMessage('authMessage',error.message,true);return;}currentUser=data.user;
    try{await loadProfile();showApp();await loadData();}catch(err){flash(err.message,true);}
  }
  async function logout(){await db.auth.signOut();currentUser=null;profile=null;showAuth();}
  function canManageDocuments(){return ['admin','employee'].includes(String(profile?.role||'').toLowerCase());}
  function formatFileSize(bytes){
    const n=Number(bytes||0);if(n<1024)return `${n} B`;if(n<1024*1024)return `${(n/1024).toFixed(1)} KB`;return `${(n/(1024*1024)).toFixed(2)} MB`;
  }
  function renderVehicleDocumentPanel(vehicleId){
    const isSaved=Boolean(vehicleId),canUpload=canManageDocuments()&&isSaved;
    for(const type of ['OR','CR']){
      const prefix=type.toLowerCase(),fileInput=$(`${prefix}File`),uploadButton=document.querySelector(`[data-upload-document="${type}"]`);
      const status=$(`${prefix}DocStatus`),actions=$(`${prefix}DocActions`);
      const doc=vehicleDocuments.find(d=>d.vehicle_id===vehicleId&&d.document_type===type);
      if(fileInput)fileInput.disabled=!canUpload;
      if(uploadButton)uploadButton.disabled=!canUpload;
      if(!isSaved){status.textContent='Save the vehicle first to attach this document.';actions.innerHTML='';continue;}
      if(doc){
        status.textContent=`Uploaded: ${doc.file_name} · ${formatFileSize(doc.file_size)} · ${dateFmt((doc.uploaded_at||'').slice(0,10))}`;
        actions.innerHTML=`<button type="button" class="table-action" data-document-action="view" data-document-type="${type}">View</button><button type="button" class="table-action" data-document-action="download" data-document-type="${type}">Download</button>`;
      }else{status.textContent=`No ${type} uploaded yet.`;actions.innerHTML='';}
    }
    const message=$('documentMessage');
    if(message)message.textContent=canManageDocuments()?'Choose a PDF, then select Upload / Replace.':'Viewer access: you can view and download documents, but cannot upload or replace them.';
    if(message)message.className='message';
  }
  async function uploadVehicleDocument(type){
    if(!canManageDocuments()){flash('Your account does not have permission to upload documents.',true);return;}
    const vehicleId=$('vehicleId').value;
    if(!vehicleId){flash('Save the vehicle before uploading its OR or CR.',true);return;}
    const input=$(type.toLowerCase()+'File'),file=input?.files?.[0];
    if(!file){flash(`Choose the ${type} PDF first.`,true);return;}
    if(!file.name.toLowerCase().endsWith('.pdf')||(file.type&&file.type!=='application/pdf')){flash('Only PDF files are allowed.',true);return;}
    if(file.size>MAX_DOCUMENT_SIZE){flash('The PDF must be 10 MB or smaller.',true);return;}
    const path=`${vehicleId}/${type}.pdf`;
    const button=document.querySelector(`[data-upload-document="${type}"]`);
    if(button){button.disabled=true;button.textContent='Uploading…';}
    try{
      const {error:uploadError}=await db.storage.from(DOCUMENT_BUCKET).upload(path,file,{upsert:true,contentType:'application/pdf',cacheControl:'3600'});
      if(uploadError)throw uploadError;
      const {error:metaError}=await db.from('vehicle_documents').upsert({
        vehicle_id:vehicleId,document_type:type,storage_path:path,file_name:file.name,file_size:file.size,uploaded_by:currentUser.id,uploaded_at:new Date().toISOString()
      },{onConflict:'vehicle_id,document_type'});
      if(metaError)throw metaError;
      const {data,error:refreshError}=await db.from('vehicle_documents').select('*').eq('vehicle_id',vehicleId);
      if(refreshError)throw refreshError;
      vehicleDocuments=vehicleDocuments.filter(d=>d.vehicle_id!==vehicleId).concat(data||[]);
      input.value='';renderVehicleDocumentPanel(vehicleId);flash(`${type} uploaded successfully.`);
    }catch(error){flash(`Could not upload ${type}: ${error.message}`,true);}
    finally{if(button){button.disabled=!canManageDocuments();button.textContent=`Upload / Replace ${type}`;}}
  }
  async function openVehicleDocument(type,action){
    const vehicleId=$('vehicleId').value;
    const doc=vehicleDocuments.find(d=>d.vehicle_id===vehicleId&&d.document_type===type);
    if(!doc){flash(`${type} document was not found.`,true);return;}
    // Open the tab immediately from the click so browser popup blockers do not block it.
    const tab=window.open('about:blank','_blank');
    if(!tab){flash('Your browser blocked the new tab. Allow pop-ups for this VMMS site and try again.',true);return;}
    try{
      const options=action==='download'?{download:doc.file_name}:undefined;
      const {data,error}=await db.storage.from(DOCUMENT_BUCKET).createSignedUrl(doc.storage_path,60,options);
      if(error)throw error;
      if(!data?.signedUrl)throw new Error('Supabase did not return a signed URL.');
      tab.opener=null;tab.location.href=data.signedUrl;
    }catch(error){tab.close();flash(`Could not ${action} ${type}: ${error.message}`,true);}
  }

  function openVehicle(v=null){
    $('vehicleForm').reset();$('vehicleId').value=v?.id||'';$('vehicleDialogTitle').textContent=v?'Edit vehicle':'Register vehicle';
    const map={vName:'vehicle_name',vPlate:'plate_number',vBrand:'brand',vModel:'model',vYear:'year',vAcquired:'date_acquired',vCost:'acquisition_cost',vMileage:'current_mileage',vStatus:'status',vLastPms:'last_pms_date',vNextPms:'next_pms_date',vInterval:'pms_interval_months',vRegNumber:'registration_number',vRegDate:'registration_date',vRegExpiry:'registration_expiration_date',vRegRenewal:'registration_renewal_date',vRemarks:'remarks'};
    Object.entries(map).forEach(([id,key])=>$(id).value=v?.[key]??(id==='vStatus'?'Operational':id==='vMileage'?'0':id==='vInterval'?'3':''));
    populateOfficeSelect();$('vOffice').value=v?.office_id||'';
    renderVehicleDocumentPanel(v?.id||'');
    $('vehicleDialog').showModal();
  }
  async function saveVehicle(e){
    e.preventDefault();const id=$('vehicleId').value,lastPms=$('vLastPms').value||null,interval=Number($('vInterval').value);let nextPms=$('vNextPms').value||null;
    if(!nextPms&&lastPms&&interval>0){const d=new Date(`${lastPms}T00:00:00`);d.setMonth(d.getMonth()+interval);nextPms=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
    const payload={vehicle_name:$('vName').value.trim(),plate_number:$('vPlate').value.trim().toUpperCase(),brand:$('vBrand').value.trim(),model:$('vModel').value.trim(),year:Number($('vYear').value),date_acquired:$('vAcquired').value||null,acquisition_cost:Number($('vCost').value||0),current_mileage:Number($('vMileage').value||0),status:$('vStatus').value,office_id:$('vOffice').value||null,last_pms_date:lastPms,next_pms_date:nextPms,pms_interval_months:interval,registration_number:$('vRegNumber').value.trim()||null,registration_date:$('vRegDate').value||null,registration_expiration_date:$('vRegExpiry').value||null,registration_renewal_date:$('vRegRenewal').value||null,remarks:$('vRemarks').value.trim()};
    const query=id?db.from('vehicles').update(payload).eq('id',id):db.from('vehicles').insert({...payload,created_by:currentUser.id});
    const {error}=await query;if(error){flash(error.message,true);return;}$('vehicleDialog').close();flash(id?'Vehicle updated.':'Vehicle registered.');await loadData();
  }
  function openMaintenance(){if(!vehicles.length){flash('Register a vehicle before adding a maintenance record.',true);return;}$('maintenanceForm').reset();$('mDate').value=new Date().toISOString().slice(0,10);$('maintenanceDialog').showModal();}
  async function saveMaintenance(e){
    e.preventDefault();const vehicleId=$('mVehicle').value;
    const payload={vehicle_id:vehicleId,service_date:$('mDate').value,maintenance_type:$('mType').value,description:$('mDescription').value.trim(),work_performed:$('mWork').value.trim(),parts_replaced:$('mParts').value.trim(),service_provider:$('mProvider').value.trim(),cost:Number($('mCost').value||0),odometer_km:$('mMileage').value?Number($('mMileage').value):null,next_due_date:$('mNextDue').value||null,status:$('mStatus').value,remarks:$('mRemarks').value.trim(),created_by:currentUser.id};
    const {error}=await db.from('maintenance_records').insert(payload);if(error){flash(error.message,true);return;}
    if(payload.status==='Completed'){const update={};if(payload.maintenance_type==='Preventive Maintenance (PMS)'){update.last_pms_date=payload.service_date;if(payload.next_due_date)update.next_pms_date=payload.next_due_date;}if(payload.odometer_km!==null)update.current_mileage=payload.odometer_km;if(payload.maintenance_type==='Corrective Repair'&&payload.next_due_date)update.next_pms_date=payload.next_due_date;if(Object.keys(update).length){const result=await db.from('vehicles').update(update).eq('id',vehicleId);if(result.error)flash(`Record saved, but vehicle summary update failed: ${result.error.message}`,true);}}
    $('maintenanceDialog').close();flash('Maintenance record saved.');await loadData();
  }
  function openIncident(record=null){
    if(!vehicles.length){flash('Register a vehicle before reporting an incident.',true);return;}
    $('incidentForm').reset();$('incidentId').value=record?.id||'';$('incidentDialogTitle').textContent=record?'Edit incident':'Report incident';
    const map={iVehicle:'vehicle_id',iDate:'incident_date',iType:'incident_type',iLocation:'location',iDescription:'description',iDamage:'damage_report',iAction:'action_taken',iEstimatedCost:'estimated_cost',iActualCost:'actual_cost',iStatus:'status',iRemarks:'remarks'};
    Object.entries(map).forEach(([id,key])=>$(id).value=record?.[key]??(id==='iDate'?new Date().toISOString().slice(0,10):id==='iEstimatedCost'||id==='iActualCost'?'0':id==='iStatus'?'Reported':''));
    $('incidentDialog').showModal();
  }
  async function saveIncident(e){
    e.preventDefault();const id=$('incidentId').value;
    const payload={vehicle_id:$('iVehicle').value,incident_date:$('iDate').value,incident_type:$('iType').value,location:$('iLocation').value.trim()||null,description:$('iDescription').value.trim(),damage_report:$('iDamage').value.trim()||null,action_taken:$('iAction').value.trim()||null,estimated_cost:Number($('iEstimatedCost').value||0),actual_cost:Number($('iActualCost').value||0),status:$('iStatus').value,remarks:$('iRemarks').value.trim()||null};
    const query=id?db.from('incident_records').update(payload).eq('id',id):db.from('incident_records').insert({...payload,created_by:currentUser.id});
    const {error}=await query;if(error){flash(error.message,true);return;}$('incidentDialog').close();flash(id?'Incident updated.':'Incident reported.');await loadData();
  }
  async function markRead(){const ids=notices.filter(n=>!n.is_read).map(n=>n.id);if(ids.length){const {error}=await db.from('notifications').update({is_read:true}).in('id',ids);if(error){flash(error.message,true);return;}}await loadData();flash('Notifications marked as read.');}

  function exportExcel(){
    if(!window.XLSX){setMessage('exportMessage','Excel export library did not load. Check your internet connection and refresh the page.',true);return;}
    const wb=XLSX.utils.book_new();
    const summary=[
      ['VEHICLE MAINTENANCE MANAGEMENT SYSTEM'],['Report generated',new Date().toLocaleString('en-PH')],
      ['Metric','Count / Amount'],['Total vehicles',vehicles.length],
      ['Operational vehicles',vehicles.filter(v=>v.status==='Operational').length],
      ['Under maintenance',vehicles.filter(v=>v.status==='Under Maintenance').length],
      ['Non-operational vehicles',vehicles.filter(v=>v.status==='Non-operational').length],
      ['Vehicles due / overdue for PMS',vehicles.filter(v=>dueState(v)).length],
      ['Maintenance records',records.length],['Incident records',incidents.length],
      ['Total maintenance expenses (PHP)',records.reduce((s,r)=>s+Number(r.cost||0),0)],
      ['Total incident actual cost (PHP)',incidents.reduce((s,r)=>s+Number(r.actual_cost||0),0)]
    ];
    const vehicleRows=vehicles.map(v=>({'Vehicle name':v.vehicle_name,'Plate number':v.plate_number,'Brand':v.brand,'Model':v.model,'Year':v.year,'Date acquired':v.date_acquired,'Acquisition cost (PHP)':Number(v.acquisition_cost||0),'Current mileage (km)':Number(v.current_mileage||0),'Status':v.status,'Last PMS date':v.last_pms_date,'Next PMS date':v.next_pms_date,'PMS interval (months)':v.pms_interval_months,'Registration number':v.registration_number,'Registration date':v.registration_date,'Registration expiration date':v.registration_expiration_date,'Registration renewal date':v.registration_renewal_date,'Remarks':v.remarks}));
    const registrationRows=vehicles.map(v=>({'Vehicle name':v.vehicle_name,'Plate number':v.plate_number,'Registration number':v.registration_number,'Registration date':v.registration_date,'Expiration date':v.registration_expiration_date,'Renewal date':v.registration_renewal_date,'Registration status':!v.registration_expiration_date?'Not recorded':v.registration_expiration_date<new Date().toISOString().slice(0,10)?'Expired':'Valid'}));
    const maintenanceRows=records.map(r=>({'Service date':r.service_date,'Vehicle':r.vehicles?.vehicle_name||'','Plate number':r.vehicles?.plate_number||'','Maintenance type':r.maintenance_type,'Description':r.description,'Work performed':r.work_performed,'Parts replaced':r.parts_replaced,'Service provider':r.service_provider,'Cost (PHP)':Number(r.cost||0),'Odometer (km)':r.odometer_km,'Next due date':r.next_due_date,'Status':r.status,'Remarks':r.remarks}));
    const incidentRows=incidents.map(r=>({'Incident date':r.incident_date,'Vehicle':r.vehicles?.vehicle_name||'','Plate number':r.vehicles?.plate_number||'','Incident type':r.incident_type,'Location':r.location,'Description':r.description,'Damage report':r.damage_report,'Action taken':r.action_taken,'Estimated cost (PHP)':Number(r.estimated_cost||0),'Actual cost (PHP)':Number(r.actual_cost||0),'Status':r.status,'Remarks':r.remarks}));
    const expenseRows=records.map(r=>({'Date':r.service_date,'Vehicle':r.vehicles?.vehicle_name||'','Plate number':r.vehicles?.plate_number||'','Expense category':r.maintenance_type,'Description':r.description,'Service provider':r.service_provider,'Amount (PHP)':Number(r.cost||0),'Status':r.status}));
    const notificationRows=notices.map(n=>({'Title':n.title,'Message':n.body,'Due date':n.due_date,'Type':n.notification_type,'Read':n.is_read?'Yes':'No','Created at':n.created_at,'Email sent at':n.email_sent_at}));
    addSheet(wb,'Dashboard Summary',summary);addSheet(wb,'Vehicle Inventory',vehicleRows);addSheet(wb,'Registration Monitoring',registrationRows);addSheet(wb,'Maintenance History',maintenanceRows);addSheet(wb,'Incident History',incidentRows);addSheet(wb,'Maintenance Expenses',expenseRows);addSheet(wb,'Notifications',notificationRows);
    XLSX.writeFile(wb,`VMMS_Report_${new Date().toISOString().slice(0,10)}.xlsx`);
    setMessage('exportMessage','Excel workbook generated successfully.');
  }
  function addSheet(wb,name,rows){
    const ws=Array.isArray(rows)&&rows.length&&Array.isArray(rows[0])?XLSX.utils.aoa_to_sheet(rows):(rows&&rows.length?XLSX.utils.json_to_sheet(rows):XLSX.utils.aoa_to_sheet([['No records available']]));
    ws['!cols']=Object.keys(rows?.[0]||{}).length?Object.keys(rows[0]).map(k=>({wch:Math.min(Math.max(k.length+4,16),32)})):[{wch:28},{wch:24}];
    XLSX.utils.book_append_sheet(wb,ws,name);
  }
  function bind(){
    $('loginForm').addEventListener('submit',login);$('logoutBtn').addEventListener('click',logout);
    $('vehicleForm').addEventListener('submit',saveVehicle);$('maintenanceForm').addEventListener('submit',saveMaintenance);$('incidentForm').addEventListener('submit',saveIncident);
    $('refreshBtn').addEventListener('click',()=>loadData().catch(e=>flash(e.message,true)));$('markReadBtn').addEventListener('click',markRead);$('exportExcelBtn').addEventListener('click',exportExcel);
    $('vehicleSearch').addEventListener('input',renderVehicles);$('vehicleStatusFilter').addEventListener('change',renderVehicles);$('maintenanceSearch').addEventListener('input',renderMaintenance);
    $('incidentSearch').addEventListener('input',renderIncidents);$('incidentStatusFilter').addEventListener('change',renderIncidents);
    $('mainNav').addEventListener('click',e=>{const b=e.target.closest('[data-page]');if(b)go(b.dataset.page);});
    document.body.addEventListener('click',e=>{
      const openV=e.target.closest('[data-open-vehicle]');if(openV)openVehicle();
      const openM=e.target.closest('[data-open-maintenance]');if(openM)openMaintenance();
      const openI=e.target.closest('[data-open-incident]');if(openI)openIncident();
      const close=e.target.closest('[data-close]');if(close)$(close.dataset.close).close();
      const edit=e.target.closest('[data-edit-vehicle]');if(edit){const v=vehicles.find(x=>x.id===edit.dataset.editVehicle);if(v)openVehicle(v);}
      const upload=e.target.closest('[data-upload-document]');if(upload)uploadVehicleDocument(upload.dataset.uploadDocument);
      const documentAction=e.target.closest('[data-document-action]');if(documentAction)openVehicleDocument(documentAction.dataset.documentType,documentAction.dataset.documentAction);
      const editI=e.target.closest('[data-edit-incident]');if(editI){const r=incidents.find(x=>x.id===editI.dataset.editIncident);if(r)openIncident(r);}
      const nav=e.target.closest('[data-go]');if(nav)go(nav.dataset.go);
    });
  }
  async function init(){
    bind();if(!configured){showAuth();setMessage('authMessage','Setup required: copy config.example.js to config.js and enter your Supabase project URL and public anon key.',true);return;}
    db=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY);
    const {data}=await db.auth.getSession();
    if(data.session){currentUser=data.session.user;try{await loadProfile();showApp();await loadData();}catch(e){flash(e.message,true);}}else showAuth();
    db.auth.onAuthStateChange(async(_event,session)=>{if(!session){showAuth();return;}currentUser=session.user;try{await loadProfile();showApp();await loadData();}catch(e){flash(e.message,true);}});
  }
  init();
})();
